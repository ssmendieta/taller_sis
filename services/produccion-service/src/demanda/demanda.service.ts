import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Lote } from '../lotes/entities/lote.entity';
import { OrdenProduccion } from '../ordenes/entities/orden-produccion.entity';
import { Demanda, ESTADO_DEMANDA_CONFIRMADA } from './entities/demanda.entity';
import { CumplimientoDemandaDto } from './dto/cumplimiento-demanda.dto';
import { ListarDemandasDto, PaginatedDemandasDto } from './dto/listar-demandas.dto';
import { ListarDemandasPlanificablesDto } from './dto/listar-demandas-planificables.dto';
import { EventoOutbox } from '../integraciones/outbox/entities/evento-outbox.entity';
import { AvisoIntegracion, avisoDesdeOutbox } from '../integraciones/outbox/aviso-outbox';
import { DEMANDA_ATENDIDA_V1 } from '../integraciones/contratos/ventas-demanda-atendida-v1';
import { AGREGADO_DEMANDA } from './demanda-atendida';

@Injectable()
export class DemandaService {
  constructor(
    @InjectRepository(Demanda)
    private readonly demandaRepository: Repository<Demanda>,
    @Optional()
    @InjectRepository(OrdenProduccion)
    private readonly ordenRepository?: Repository<OrdenProduccion>,
    @Optional()
    @InjectRepository(Lote)
    private readonly loteRepository?: Repository<Lote>,
    @Optional()
    @InjectRepository(EventoOutbox)
    private readonly outboxRepository?: Repository<EventoOutbox>,
  ) {}

  /** ABC-434: aviso a Ventas (DemandaAtendida.v1) de cada demanda; sin evento no aparece. */
  private async avisosVentas(demandaIds: string[]): Promise<Map<string, AvisoIntegracion>> {
    if (!this.outboxRepository || demandaIds.length === 0) return new Map();
    const eventos = await this.outboxRepository.find({
      where: { aggregateType: AGREGADO_DEMANDA, eventType: DEMANDA_ATENDIDA_V1, aggregateId: In(demandaIds) },
    });
    return new Map(eventos.map((e) => [String(e.aggregateId), avisoDesdeOutbox(e)]));
  }

  // ABC-449 (ABC-413): devuelve las órdenes de una demanda y su porcentaje de cumplimiento.
  async obtenerCumplimiento(demandaId: string): Promise<CumplimientoDemandaDto> {
    if (!/^\d+$/.test(demandaId)) {
      throw new NotFoundException(`Demanda con id ${demandaId} no encontrada`);
    }

    const demanda = await this.demandaRepository.findOne({
      where: { id: demandaId },
      relations: { items: true },
    });
    if (!demanda) {
      throw new NotFoundException(`Demanda con id ${demandaId} no encontrada`);
    }

    const cantidadPedida = Number(
      (demanda.items || [])
        .reduce((acc, item) => acc + Number(item.cantidad || 0), 0)
        .toFixed(4),
    );

    const ordenRepo =
      this.ordenRepository ?? this.demandaRepository.manager.getRepository(OrdenProduccion);
    const ordenesDb = await ordenRepo.find({
      where: { demanda_id: demanda.id },
      order: { id: 'ASC' },
    });

    const producidoPorOrden = new Map<string, number>();
    if (ordenesDb.length > 0) {
      const loteRepo =
        this.loteRepository ?? this.demandaRepository.manager.getRepository(Lote);
      const ordenIds = ordenesDb.map((o) => String(o.id));
      const filasLotes = await loteRepo
        .createQueryBuilder('lote')
        .select('lote.ordenId', 'ordenId')
        .addSelect('COALESCE(SUM(lote.cantidad), 0)', 'totalProducido')
        .where('lote.ordenId IN (:...ordenIds)', { ordenIds })
        .groupBy('lote.ordenId')
        .getRawMany<{ ordenId: string; totalProducido: string }>();

      for (const fila of filasLotes) {
        producidoPorOrden.set(String(fila.ordenId), Number(fila.totalProducido || 0));
      }
    }

    const ordenes = ordenesDb.map((o) => ({
      id: o.id,
      codigo: o.codigo,
      productoId: o.producto_id,
      estado: o.estado,
      cantidadSolicitada: Number(o.cantidad || 0),
      cantidadProducida: Number((producidoPorOrden.get(String(o.id)) ?? 0).toFixed(4)),
      fechaProgramada: typeof o.fecha_programada === 'string' ? o.fecha_programada : String(o.fecha_programada),
      creadoEn: o.creado_en instanceof Date ? o.creado_en.toISOString() : String(o.creado_en),
    }));

    const cantidadProducida = Number(
      ordenes.reduce((acc, o) => acc + o.cantidadProducida, 0).toFixed(4),
    );

    const porcentajeRaw =
      ordenes.length > 0 && cantidadPedida > 0 && cantidadProducida > 0
        ? (cantidadProducida / cantidadPedida) * 100
        : 0;
    const porcentajeCumplido = Math.min(100, Number(porcentajeRaw.toFixed(2)));

    return {
      demandaId: demanda.id,
      origen: demanda.origen,
      demandaExternaId: demanda.demandaExternaId,
      estado: demanda.estado,
      fechaRequerida:
        typeof demanda.fechaRequerida === 'string'
          ? demanda.fechaRequerida
          : String(demanda.fechaRequerida),
      cantidadPedida,
      cantidadProducida,
      porcentajeCumplido,
      unidades: [...new Set((demanda.items || []).map((item) => item.unidad).filter(Boolean))],
      ordenes,
    };
  }

  // ABC-444: obtiene una demanda confirmada con sus ítems para crear una orden.
  async obtenerParaOrden(demandaId: string): Promise<Demanda> {
    const demanda = await this.demandaRepository.findOne({
      where: { id: demandaId },
      relations: { items: true },
    });
    if (!demanda) {
      throw new NotFoundException(`Demanda con id ${demandaId} no encontrada`);
    }
    if (demanda.estado !== ESTADO_DEMANDA_CONFIRMADA) {
      throw new ConflictException('Solo se pueden crear órdenes desde demandas confirmadas');
    }
    return demanda;
  }

  // ABC-446: orden vigente (no cancelada) de cada producto de las demandas indicadas.
  private async ordenesVigentes(demandaIds: string[]): Promise<Map<string, { id: string; codigo: string }>> {
    if (demandaIds.length === 0) return new Map();
    const filas = (await this.demandaRepository.query(
      `SELECT o.id::text AS id, o.codigo, o.demanda_id::text AS demanda_id, r.producto_codigo
         FROM ordenes_produccion o
         INNER JOIN recetas r ON r.id = o.receta_id
        WHERE o.demanda_id = ANY($1::bigint[]) AND o.estado <> 'CANCELADA'
        ORDER BY o.id`,
      [demandaIds],
    )) as Array<{ id: string; codigo: string; demanda_id: string; producto_codigo: string }>;
    return new Map(filas.map((f) => [`${f.demanda_id}|${f.producto_codigo}`, { id: f.id, codigo: f.codigo }]));
  }

  async listar(dto: ListarDemandasDto): Promise<PaginatedDemandasDto> {
    return this.consultar(dto);
  }

  async listarPlanificables(
    dto: ListarDemandasPlanificablesDto,
  ): Promise<PaginatedDemandasDto> {
    return this.consultar({ ...dto, estado: ESTADO_DEMANDA_CONFIRMADA }, true);
  }

  private async consultar(
    dto: ListarDemandasDto,
    soloPlanificables = false,
  ): Promise<PaginatedDemandasDto> {
    const page = Math.max(1, Number(dto.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(dto.limit) || 10));
    const skip = (page - 1) * limit;

    const qb = this.demandaRepository
      .createQueryBuilder('demanda')
      .leftJoinAndSelect('demanda.items', 'item')
      // Un JOIN por cada producto no debe duplicar demandas ni alterar el total.
      .distinct(true);

    if (dto.origen) {
      qb.andWhere('demanda.origen = :origen', { origen: dto.origen });
    }

    if (dto.estado) {
      qb.andWhere('demanda.estado = :estado', { estado: dto.estado });
    }

    // ABC-446: deja de ser planificable cuando cada producto ya tiene una orden vigente.
    if (soloPlanificables) {
      qb.andWhere(`EXISTS (
        SELECT 1 FROM demandas_items di
         WHERE di.demanda_id = demanda.id
           AND NOT EXISTS (
             SELECT 1 FROM ordenes_produccion o
              INNER JOIN recetas r ON r.id = o.receta_id
              WHERE o.demanda_id = demanda.id AND o.estado <> 'CANCELADA' AND r.producto_codigo = di.producto_codigo))`);
    }

    qb.orderBy(
      soloPlanificables ? 'demanda.confirmadaEn' : 'demanda.recibidaEn',
      'DESC',
    )
      .addOrderBy('demanda.id', 'DESC')
      .skip(skip)
      .take(limit);

    const [demandas, total] = await qb.getManyAndCount();
    const ordenes = soloPlanificables ? await this.ordenesVigentes(demandas.map((d) => d.id)) : new Map();
    const avisos = await this.avisosVentas(demandas.map((d) => String(d.id)));

    const items = demandas.map((d) => ({
      id: d.id,
      origen: d.origen,
      demandaExternaId: d.demandaExternaId,
      fechaRequerida: typeof d.fechaRequerida === 'string' ? d.fechaRequerida : String(d.fechaRequerida),
      estado: d.estado,
      recibidaEn: d.recibidaEn instanceof Date ? d.recibidaEn.toISOString() : String(d.recibidaEn),
      confirmadaEn: d.confirmadaEn ? (d.confirmadaEn instanceof Date ? d.confirmadaEn.toISOString() : String(d.confirmadaEn)) : null,
      items: (d.items || []).map((it) => ({
        id: it.id,
        productoCodigo: it.productoCodigo,
        cantidad: it.cantidad,
        unidad: it.unidad,
        ...(soloPlanificables ? { orden: ordenes.get(`${d.id}|${it.productoCodigo}`) ?? null } : {}),
      })),
      totalItems: (d.items || []).length,
      // ABC-434: null = la demanda aún no quedó atendida (no hay aviso a Ventas).
      aviso: avisos.get(String(d.id)) ?? null,
    }));

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 0,
    };
  }
}
