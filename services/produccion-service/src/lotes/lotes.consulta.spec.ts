import { BadRequestException } from '@nestjs/common';
import { LotesService, avisoInventarioDesdeOutbox } from './lotes.service';

describe('ABC-296: consulta de lotes por código de orden', () => {
  const getMany = jest.fn();
  const find = jest.fn();
  const queryBuilder = {
    innerJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany,
  };
  const dataSource = { getRepository: jest.fn().mockReturnValue({ createQueryBuilder: () => queryBuilder, find }) } as any;
  const lote = (id: string, codigo: string) => ({
    id, codigo, ordenId: '8', orden: { codigo: 'ORD-7', producto_id: 3 }, cantidad: '10.0000',
    responsableUsuarioId: '42', fechaHora: new Date('2026-10-13T00:00:00Z'),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    find.mockResolvedValue([]);
  });

  it('devuelve datos persistidos de los lotes asociados a la orden', async () => {
    getMany.mockResolvedValue([lote('4', 'L-1')]);
    const result = await new LotesService(dataSource).findByOrderCode(' ORD-7 ');
    expect(queryBuilder.where).toHaveBeenCalledWith('orden.codigo = :codigo', { codigo: 'ORD-7' });
    expect(result[0]).toMatchObject({ id: '4', codigo: 'L-1', ordenCodigo: 'ORD-7', productoId: '3', cantidad: '10.0000', responsableUsuarioId: '42' });
  });

  it('rechaza un código vacío', async () => {
    await expect(new LotesService(dataSource).findByOrderCode('  ')).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('ABC-440: estado del aviso a Inventarios de cada lote', () => {
    const creado = new Date('2026-11-20T10:00:00Z');
    const evento = (aggregateId: string, extra: Record<string, unknown>) => ({
      aggregateId, estado: 'PENDIENTE', intentos: 0, ultimoError: null, publicadoEn: null,
      ultimoIntentoEn: null, proximoIntentoEn: creado, creadoEn: creado, ...extra,
    });

    it('busca solo los eventos ProductoTerminadoIngresado.v1 de los lotes consultados', async () => {
      getMany.mockResolvedValue([lote('4', 'L-1'), lote('5', 'L-2')]);
      await new LotesService(dataSource).findByOrderCode('ORD-7');
      const { where } = find.mock.calls[0][0];
      expect(where).toMatchObject({ aggregateType: 'Lote', eventType: 'ProductoTerminadoIngresado.v1' });
      expect(where.aggregateId.value).toEqual(['4', '5']);
    });

    it('cada lote recibe su aviso: publicado, con error o pendiente; sin evento queda null', async () => {
      getMany.mockResolvedValue([lote('4', 'L-1'), lote('5', 'L-2'), lote('6', 'L-3'), lote('7', 'L-ANTIGUO')]);
      find.mockResolvedValue([
        evento('4', { estado: 'PUBLICADO', intentos: 1, publicadoEn: new Date('2026-11-20T10:00:05Z') }),
        evento('5', { intentos: 2, ultimoError: 'Pub/Sub no disponible', ultimoIntentoEn: new Date('2026-11-20T10:01:00Z'),
          proximoIntentoEn: new Date('2026-11-20T10:03:00Z') }),
        evento('6', {}),
      ]);
      const result = await new LotesService(dataSource).findByOrderCode('ORD-7');
      expect(result.map((l) => [l.codigo, l.aviso])).toEqual([
        ['L-1', { estado: 'PUBLICADO', fecha: new Date('2026-11-20T10:00:05Z'), intentos: 1, error: null, proximoIntento: null }],
        ['L-2', { estado: 'ERROR', fecha: new Date('2026-11-20T10:01:00Z'), intentos: 2, error: 'Pub/Sub no disponible',
          proximoIntento: new Date('2026-11-20T10:03:00Z') }],
        ['L-3', { estado: 'PENDIENTE', fecha: creado, intentos: 0, error: null, proximoIntento: null }],
        ['L-ANTIGUO', null],
      ]);
    });

    it('sin lotes no consulta el outbox', async () => {
      getMany.mockResolvedValue([]);
      expect(await new LotesService(dataSource).findByOrderCode('ORD-7')).toEqual([]);
      expect(find).not.toHaveBeenCalled();
    });

    it('un evento en proceso se muestra pendiente, o con error si el intento anterior falló', () => {
      expect(avisoInventarioDesdeOutbox(evento('1', { estado: 'PROCESANDO', intentos: 1 }) as any).estado).toBe('PENDIENTE');
      expect(avisoInventarioDesdeOutbox(evento('1', { estado: 'PROCESANDO', intentos: 2, ultimoError: 'timeout' }) as any).estado).toBe('ERROR');
      // Publicado después de fallar: ya no muestra el error anterior.
      expect(avisoInventarioDesdeOutbox(evento('1', { estado: 'PUBLICADO', intentos: 3, ultimoError: 'timeout',
        publicadoEn: creado }) as any)).toMatchObject({ estado: 'PUBLICADO', error: null });
    });
  });
});
