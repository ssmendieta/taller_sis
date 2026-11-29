import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { ResultadoConforme } from '../calidad/entities/resultado-conforme.entity';
import { TipoResultadoCalidad } from '../calidad/entities/tipo-resultado-calidad.enum';
import { OrdenProduccion } from '../ordenes/entities/orden-produccion.entity';
import { Lote } from './entities/lote.entity';
import { registrarDemandaAtendidaSiCorresponde } from '../demanda/demanda-atendida';
import { crearEventoProductoTerminadoIngresado } from '../integraciones/outbox/crear-evento-producto-terminado-ingresado';
import { ESTADO_OUTBOX_PENDIENTE, EventoOutbox } from '../integraciones/outbox/entities/evento-outbox.entity';
import { AvisoIntegracion, EstadoAviso, avisoDesdeOutbox } from '../integraciones/outbox/aviso-outbox';
import { PRODUCTO_TERMINADO_INGRESADO_V1 } from '../integraciones/contratos/producto-terminado-ingresado-v1';

export interface CrearLoteInput {
  ordenId: number;
  codigo: string;
  cantidad: number;
}

// ABC-440: estado del aviso a Inventarios (ProductoTerminadoIngresado.v1); lógica compartida en el outbox.
export type EstadoAvisoInventario = EstadoAviso;
export type AvisoInventarioLote = AvisoIntegracion;
export { avisoDesdeOutbox as avisoInventarioDesdeOutbox };

function unidadesEscaladas(valor: string): bigint {
  const [entero, decimales = ''] = valor.split('.');
  return BigInt(entero) * 10000n + BigInt(decimales.padEnd(4, '0'));
}

@Injectable()
export class LotesService {
  constructor(private readonly dataSource: DataSource) {}

  async findByOrderCode(ordenCodigo: string) {
    const codigo = typeof ordenCodigo === 'string' ? ordenCodigo.trim() : '';
    if (!codigo || codigo.length > 50) {
      throw new BadRequestException('El código de orden es obligatorio');
    }
    const lotes = await this.dataSource.getRepository(Lote)
      .createQueryBuilder('lote')
      .innerJoinAndSelect('lote.orden', 'orden')
      .where('orden.codigo = :codigo', { codigo })
      .orderBy('lote.id', 'ASC')
      .getMany();
    // ABC-440: estado del aviso a Inventarios de cada lote; null = el lote no tiene aviso.
    const eventos = lotes.length
      ? await this.dataSource.getRepository(EventoOutbox).find({
        where: {
          aggregateType: 'Lote',
          eventType: PRODUCTO_TERMINADO_INGRESADO_V1,
          aggregateId: In(lotes.map((l) => String(l.id))),
        },
      })
      : [];
    const avisos = new Map(eventos.map((e) => [String(e.aggregateId), avisoDesdeOutbox(e)]));
    return lotes.map((lote) => ({
      id: String(lote.id),
      codigo: lote.codigo,
      ordenId: String(lote.ordenId),
      ordenCodigo: lote.orden.codigo,
      productoId: String(lote.orden.producto_id),
      cantidad: lote.cantidad,
      responsableUsuarioId: String(lote.responsableUsuarioId),
      fechaHora: lote.fechaHora,
      aviso: avisos.get(String(lote.id)) ?? null,
    }));
  }

  async create(dto: CrearLoteInput, usuarioId: number): Promise<Lote> {
    if (!Number.isSafeInteger(usuarioId) || usuarioId < 1) {
      throw new UnauthorizedException('Debe iniciar sesión');
    }
    if (!Number.isSafeInteger(dto.ordenId) || dto.ordenId < 1 ||
        !Number.isFinite(dto.cantidad) || dto.cantidad <= 0 || dto.cantidad > 9999999999.9999 ||
        Number(dto.cantidad.toFixed(4)) !== dto.cantidad) {
      throw new BadRequestException('Orden y cantidad deben ser positivas; cantidad admite hasta cuatro decimales');
    }
    if (typeof dto.codigo !== 'string' || !dto.codigo.trim() || dto.codigo.trim().length > 80) {
      throw new BadRequestException('El código de lote es obligatorio y admite hasta 80 caracteres');
    }
    const codigo = dto.codigo.trim();

    try {
      return await this.dataSource.transaction(async (manager) => {
        const orden = await manager.findOne(OrdenProduccion, {
          where: { id: dto.ordenId }, lock: { mode: 'pessimistic_write' },
        });
        if (!orden) throw new NotFoundException(`Orden con id ${dto.ordenId} no encontrada`);

        const lotes = manager.getRepository(Lote);
        if (await lotes.existsBy({ codigo })) {
          throw new ConflictException('Ya existe un lote con este código');
        }
        const conformes = await manager.getRepository(ResultadoConforme).createQueryBuilder('resultado')
          .select('COALESCE(SUM(resultado.cantidad), 0)::text', 'total')
          .where('resultado.ordenId = :ordenId', { ordenId: String(dto.ordenId) })
          .andWhere('resultado.tipo = :tipo', { tipo: TipoResultadoCalidad.CONFORME })
          .getRawOne<{ total: string }>();
        const asignados = await lotes.createQueryBuilder('lote')
          .select('COALESCE(SUM(lote.cantidad), 0)::text', 'total')
          .where('lote.ordenId = :ordenId', { ordenId: String(dto.ordenId) })
          .getRawOne<{ total: string }>();
        if (unidadesEscaladas(asignados.total) + unidadesEscaladas(dto.cantidad.toFixed(4)) > unidadesEscaladas(conformes.total)) {
          throw new ConflictException('La cantidad supera los conformes disponibles sin asignar de la orden');
        }
        const lote = await manager.save(Lote, {
          codigo, ordenId: String(dto.ordenId), cantidad: dto.cantidad.toFixed(4),
          responsableUsuarioId: String(usuarioId),
        });
        const evento = crearEventoProductoTerminadoIngresado(lote, orden);
        await manager.save(EventoOutbox, {
          eventId: evento.eventId,
          correlationId: evento.correlationId,
          eventType: evento.eventType,
          aggregateType: 'Lote',
          aggregateId: lote.id,
          payload: evento,
          estado: ESTADO_OUTBOX_PENDIENTE,
        });
        // ABC-432: un lote de una orden ya terminada puede completar su demanda.
        if (orden.estado === 'FINALIZADA') {
          await registrarDemandaAtendidaSiCorresponde(manager, orden.demanda_id);
        }
        return lote;
      });
    } catch (error) {
      const dbError = error?.driverError ?? error;
      if (dbError?.code === '23505' && dbError.constraint === 'uq_lotes_codigo') {
        throw new ConflictException('Ya existe un lote con este código');
      }
      throw error;
    }
  }
}
