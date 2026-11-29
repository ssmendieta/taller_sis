import { ESTADO_OUTBOX_PUBLICADO, EventoOutbox } from './entities/evento-outbox.entity';

// ABC-440 y ABC-434: estado de un aviso de integración (evento del outbox) tal como lo
// ve la pantalla. Lo usan los lotes (ProductoTerminadoIngresado) y las demandas (DemandaAtendida).

export type EstadoAviso = 'PENDIENTE' | 'PUBLICADO' | 'ERROR';

export interface AvisoIntegracion {
  estado: EstadoAviso;
  /** Publicado: cuándo se confirmó. Error: último intento. Pendiente: cuándo se registró. */
  fecha: Date | null;
  intentos: number;
  /** Mensaje seguro del último fallo; solo en ERROR. */
  error: string | null;
  /** Próximo reintento programado; solo en ERROR. */
  proximoIntento: Date | null;
}

export type EventoOutboxAviso = Pick<EventoOutbox,
  'estado' | 'intentos' | 'ultimoError' | 'publicadoEn' | 'ultimoIntentoEn' | 'proximoIntentoEn' | 'creadoEn'>;

/**
 * El outbox reintenta sin estado terminal de error: un fallo deja el evento PENDIENTE
 * con ultimo_error hasta que se publica. Se muestra ERROR mientras haya un fallo sin publicar.
 */
export function avisoDesdeOutbox(evento: EventoOutboxAviso): AvisoIntegracion {
  if (evento.estado === ESTADO_OUTBOX_PUBLICADO) {
    return { estado: 'PUBLICADO', fecha: evento.publicadoEn ?? null, intentos: evento.intentos, error: null, proximoIntento: null };
  }
  if (evento.ultimoError) {
    return {
      estado: 'ERROR',
      fecha: evento.ultimoIntentoEn ?? null,
      intentos: evento.intentos,
      error: evento.ultimoError,
      proximoIntento: evento.proximoIntentoEn ?? null,
    };
  }
  return { estado: 'PENDIENTE', fecha: evento.creadoEn ?? null, intentos: evento.intentos, error: null, proximoIntento: null };
}
