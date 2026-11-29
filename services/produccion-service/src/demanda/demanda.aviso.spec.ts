import { DemandaService } from './demanda.service';
import { avisoDesdeOutbox } from '../integraciones/outbox/aviso-outbox';

// ABC-434 (HU ABC-410): estado del aviso a Ventas (DemandaAtendida.v1) en el listado de demandas.
function crearQueryBuilder(resultado: any[]) {
  return {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    distinct: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([resultado, resultado.length]),
  };
}

const demanda = (id: string) => ({
  id, origen: 'VENTAS', demandaExternaId: `PED-${id}`, fechaRequerida: '2026-11-20', estado: 'CONFIRMADA',
  recibidaEn: new Date('2026-11-06T10:00:00Z'), confirmadaEn: new Date('2026-11-07T10:00:00Z'), items: [],
});
const creado = new Date('2026-11-25T14:00:00Z');
const evento = (aggregateId: string, extra: Record<string, unknown> = {}) => ({
  aggregateId, estado: 'PENDIENTE', intentos: 0, ultimoError: null, publicadoEn: null,
  ultimoIntentoEn: null, proximoIntentoEn: creado, creadoEn: creado, ...extra,
});

function crearServicio(demandas: any[], eventos: any[]) {
  const qb = crearQueryBuilder(demandas);
  const outbox = { find: jest.fn().mockResolvedValue(eventos) };
  const repositorio = { createQueryBuilder: jest.fn().mockReturnValue(qb), query: jest.fn().mockResolvedValue([]) };
  return { servicio: new DemandaService(repositorio as any, undefined, undefined, outbox as any), outbox };
}

describe('ABC-434: estado del aviso a Ventas en las demandas', () => {
  it('busca solo los eventos DemandaAtendida.v1 de las demandas listadas', async () => {
    const { servicio, outbox } = crearServicio([demanda('21'), demanda('22')], []);
    await servicio.listar({} as any);
    const { where } = outbox.find.mock.calls[0][0];
    expect(where).toMatchObject({ aggregateType: 'Demanda', eventType: 'DemandaAtendida.v1' });
    expect(where.aggregateId.value).toEqual(['21', '22']);
  });

  it('cada demanda recibe su aviso: publicado, con error o pendiente; sin atender queda null', async () => {
    const { servicio } = crearServicio([demanda('21'), demanda('22'), demanda('23'), demanda('24')], [
      evento('21', { estado: 'PUBLICADO', intentos: 1, publicadoEn: new Date('2026-11-25T14:00:04Z') }),
      evento('22', { intentos: 3, ultimoError: 'Pub/Sub no disponible', ultimoIntentoEn: new Date('2026-11-25T14:02:00Z'),
        proximoIntentoEn: new Date('2026-11-25T14:06:00Z') }),
      evento('23'),
    ]);
    const { items } = await servicio.listar({} as any);
    expect(items.map((d) => [d.demandaExternaId, d.aviso])).toEqual([
      ['PED-21', { estado: 'PUBLICADO', fecha: new Date('2026-11-25T14:00:04Z'), intentos: 1, error: null, proximoIntento: null }],
      ['PED-22', { estado: 'ERROR', fecha: new Date('2026-11-25T14:02:00Z'), intentos: 3, error: 'Pub/Sub no disponible',
        proximoIntento: new Date('2026-11-25T14:06:00Z') }],
      ['PED-23', { estado: 'PENDIENTE', fecha: creado, intentos: 0, error: null, proximoIntento: null }],
      ['PED-24', null],
    ]);
  });

  it('las demandas planificables también traen su aviso', async () => {
    const { servicio } = crearServicio([demanda('21')], [evento('21')]);
    const { items } = await servicio.listarPlanificables({} as any);
    expect(items[0].aviso).toMatchObject({ estado: 'PENDIENTE' });
  });

  it('una página sin demandas no consulta el outbox', async () => {
    const { servicio, outbox } = crearServicio([], []);
    expect((await servicio.listar({} as any)).items).toEqual([]);
    expect(outbox.find).not.toHaveBeenCalled();
  });

  it('sin repositorio del outbox (dobles antiguos) el aviso queda null y no falla', async () => {
    const qb = crearQueryBuilder([demanda('21')]);
    const servicio = new DemandaService({ createQueryBuilder: jest.fn().mockReturnValue(qb) } as any);
    expect((await servicio.listar({} as any)).items[0].aviso).toBeNull();
  });

  it('usa la misma regla que el aviso de los lotes: publicado después de fallar ya no muestra error', () => {
    expect(avisoDesdeOutbox(evento('1', { estado: 'PROCESANDO', intentos: 2, ultimoError: 'timeout' }) as any).estado).toBe('ERROR');
    expect(avisoDesdeOutbox(evento('1', { estado: 'PUBLICADO', intentos: 3, ultimoError: 'timeout', publicadoEn: creado }) as any))
      .toMatchObject({ estado: 'PUBLICADO', error: null });
  });
});
