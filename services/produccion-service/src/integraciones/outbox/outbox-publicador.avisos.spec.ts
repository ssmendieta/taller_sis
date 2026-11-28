import { DEMANDA_ATENDIDA_V1_EJEMPLO } from '../contratos/ventas-demanda-atendida-v1';
import { PRODUCTO_TERMINADO_INGRESADO_V1_EJEMPLO } from '../contratos/producto-terminado-ingresado-v1';
import { PubSubPublisherService } from '../pubsub/pubsub-publisher.service';
import { PubSubEvent } from '../pubsub/pubsub.types';
import {
  ESTADO_OUTBOX_PENDIENTE,
  ESTADO_OUTBOX_PROCESANDO,
  ESTADO_OUTBOX_PUBLICADO,
  EventoOutbox,
} from './entities/evento-outbox.entity';
import { OutboxPublicadorService } from './outbox-publicador.service';
import { OutboxStore } from './outbox.store';

const INICIO = new Date('2026-11-28T12:00:00.000Z');
const despues = (ms: number) => new Date(INICIO.getTime() + ms);

// Doble mínimo: un solo evento, reclamable si está pendiente y venció su espera.
class OutboxDeUnEvento implements OutboxStore {
  constructor(readonly evento: EventoOutbox) {}

  async reclamarPendientes({ ahora }: { ahora: Date }): Promise<EventoOutbox[]> {
    if (this.evento.estado !== ESTADO_OUTBOX_PENDIENTE || this.evento.proximoIntentoEn > ahora) return [];
    this.evento.estado = ESTADO_OUTBOX_PROCESANDO;
    this.evento.intentos += 1;
    return [this.evento];
  }

  async marcarPublicado(evento: EventoOutbox, messageId: string): Promise<boolean> {
    Object.assign(evento, { estado: ESTADO_OUTBOX_PUBLICADO, messageId, ultimoError: null });
    return true;
  }

  async marcarFallo(evento: EventoOutbox, ultimoError: string, proximoIntentoEn: Date): Promise<boolean> {
    Object.assign(evento, { estado: ESTADO_OUTBOX_PENDIENTE, ultimoError, proximoIntentoEn });
    return true;
  }
}

function preparar(payload: PubSubEvent<unknown>, publishMessage: jest.Mock) {
  const evento = {
    id: '1', eventId: payload.eventId, eventType: payload.eventType, correlationId: payload.correlationId,
    payload, estado: ESTADO_OUTBOX_PENDIENTE, intentos: 0, messageId: null, ultimoError: null,
    proximoIntentoEn: INICIO,
  } as EventoOutbox;
  const topic = jest.fn(() => ({ publishMessage }));
  const service = new OutboxPublicadorService(
    new OutboxDeUnEvento(evento),
    new PubSubPublisherService(
      { enabled: true, projectId: 'proyecto', topicId: 'topic-unico' },
      { topic } as any,
    ),
    { enabled: false, batchSize: 10, pollIntervalMs: 5000, leaseMs: 30000, retryBaseMs: 1000, retryMaxMs: 60000 },
  );
  return { evento, service, topic };
}

describe.each([
  ['ABC-433', 'DemandaAtendida', DEMANDA_ATENDIDA_V1_EJEMPLO as PubSubEvent<unknown>],
  ['ABC-439', 'ProductoTerminadoIngresado', PRODUCTO_TERMINADO_INGRESADO_V1_EJEMPLO as PubSubEvent<unknown>],
])('%s: publicación de %s desde el outbox', (_clave, _nombre, ejemplo) => {
  // El backoff se calcula desde la hora del fallo: el reloj debe coincidir con INICIO.
  beforeEach(() => jest.useFakeTimers({ now: INICIO }));
  afterEach(() => jest.useRealTimers());

  it('publica en el topic compartido con el eventId como atributo y guarda la confirmación', async () => {
    const publishMessage = jest.fn().mockResolvedValue('mensaje-1');
    const { evento, service, topic } = preparar(ejemplo, publishMessage);

    await expect(service.procesarPendientes(INICIO)).resolves.toMatchObject({ publicados: 1, fallidos: 0 });

    expect(topic).toHaveBeenCalledWith('topic-unico');
    const [[mensaje]] = publishMessage.mock.calls;
    expect(JSON.parse(mensaje.data.toString('utf8'))).toEqual(ejemplo);
    expect(mensaje.attributes).toEqual({
      eventId: ejemplo.eventId, eventType: ejemplo.eventType,
      source: 'produccion-service', correlationId: ejemplo.correlationId,
    });
    expect(evento).toMatchObject({ estado: ESTADO_OUTBOX_PUBLICADO, messageId: 'mensaje-1' });
  });

  it('un duplicado no genera un segundo mensaje: lo publicado no se vuelve a enviar', async () => {
    const publishMessage = jest.fn().mockResolvedValue('mensaje-1');
    const { service } = preparar(ejemplo, publishMessage);

    await service.procesarPendientes(INICIO);
    await expect(service.procesarPendientes(despues(3600000))).resolves.toMatchObject({ reclamados: 0 });

    expect(publishMessage).toHaveBeenCalledTimes(1);
  });

  it('tras un fallo registra el error y reintenta el mismo mensaje', async () => {
    const publishMessage = jest.fn()
      .mockRejectedValueOnce(new Error('Pub/Sub no disponible'))
      .mockResolvedValueOnce('mensaje-2');
    const { evento, service } = preparar(ejemplo, publishMessage);

    await expect(service.procesarPendientes(INICIO)).resolves.toMatchObject({ fallidos: 1 });
    expect(evento).toMatchObject({
      estado: ESTADO_OUTBOX_PENDIENTE, ultimoError: 'Pub/Sub no disponible', messageId: null,
    });
    await expect(service.procesarPendientes(despues(999))).resolves.toMatchObject({ reclamados: 0 });
    await expect(service.procesarPendientes(despues(1000))).resolves.toMatchObject({ publicados: 1 });

    expect(evento).toMatchObject({ estado: ESTADO_OUTBOX_PUBLICADO, intentos: 2, messageId: 'mensaje-2' });
    const [[primero], [reintento]] = publishMessage.mock.calls;
    expect(reintento).toEqual(primero);
  });

  it.each([
    ['sin datos', { ...ejemplo, data: {} }],
    ['de una versión no soportada', { ...ejemplo, eventType: ejemplo.eventType.replace('.v1', '.v2') }],
  ])('no publica un mensaje %s y deja el error en el outbox', async (_caso, invalido) => {
    const publishMessage = jest.fn();
    const { evento, service } = preparar(invalido, publishMessage);

    await expect(service.procesarPendientes(INICIO)).resolves.toMatchObject({ fallidos: 1 });

    expect(publishMessage).not.toHaveBeenCalled();
    expect(evento.estado).toBe(ESTADO_OUTBOX_PENDIENTE);
    expect(evento.ultimoError).toContain('v1 invalido');
  });
});
