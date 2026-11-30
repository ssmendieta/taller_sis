import {
  Body,
  Controller,
  Get,
  Header,
  BadRequestException,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Put,
  Query,
  Req,
  SetMetadata,
  StreamableFile,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { PermisoLogisticaGuard, PERMISO_LOGISTICA } from '../auth/permiso-logistica.guard';
import { PERMISO_CONSULTAR_RUTAS } from '../rutas/rutas.controller';
import { DashboardService } from './dashboard.service';
import { exportarKpis } from '../reportes/exportadores/exportacion-kpis.exportador';
import { FormatoExportacionKpis } from '../reportes/exportadores/plantilla-kpis';
import { FiltroDashboardDto, FiltroRankingDto, FiltroSerieSemanalDto } from './dto/filtro-dashboard.dto';
import { GuardarMetaKpiDto } from './dto/guardar-meta-kpi.dto';
import { AvisoKpiResponse, AvisosSinLeerResponse, DetalleKpiResponse, RankingKpisResponse, KpisSemaforoResponse, MetaKpiResponse, SerieSemanalKpiResponse } from './dashboard.interface';
import { MetricasDashboardLogisticaResponse } from './dashboard.interface';

// ABC-328: Métricas e indicadores del dashboard de logística (ABC-107).
// Monitorea boletas por estado, rutas planificadas, entregas e incidencias de transporte.
export const PERMISO_GESTIONAR_METAS_KPI = 'kpis.metas.gestionar';

@Controller('dashboard')
@UseGuards(PermisoLogisticaGuard)
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('metricas')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerMetricas(
    @Query() query: FiltroDashboardDto,
  ): Promise<MetricasDashboardLogisticaResponse> {
    return this.dashboardService.obtenerMetricas(query);
  }

  @Get('indicadores')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerIndicadores(
    @Query() query: FiltroDashboardDto,
  ): Promise<MetricasDashboardLogisticaResponse> {
    return this.dashboardService.obtenerMetricas(query);
  }

  // ABC-495: metas de KPI y semáforo.
  @Get('kpis/metas')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  listarMetas(): Promise<MetaKpiResponse[]> {
    return this.dashboardService.listarMetas();
  }

  @Get('kpis/metas/:kpi')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerMeta(@Param('kpi') kpi: string): Promise<MetaKpiResponse> {
    return this.dashboardService.obtenerMeta(kpi);
  }

  @Put('kpis/metas/:kpi')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_GESTIONAR_METAS_KPI)
  guardarMeta(
    @Param('kpi') kpi: string,
    @Body() dto: GuardarMetaKpiDto,
    @Req() req: { usuarioId?: number | string },
  ): Promise<MetaKpiResponse> {
    return this.dashboardService.guardarMeta(kpi, dto, req.usuarioId);
  }

  // ABC-500: avisos de KPI en rojo.
  @Get('kpis/avisos')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  listarAvisos(@Query('leido') leido?: string): Promise<AvisoKpiResponse[]> {
    if (leido !== undefined && leido !== 'true' && leido !== 'false') {
      throw new BadRequestException('El filtro "leido" debe ser true o false.');
    }
    return this.dashboardService.listarAvisos(leido === undefined ? undefined : leido === 'true');
  }

  // ABC-526: cantidad de avisos pendientes (sin leer).
  @Get('kpis/avisos/sin-leer')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  contarAvisosSinLeer(): Promise<AvisosSinLeerResponse> {
    return this.dashboardService.contarAvisosSinLeer();
  }

  @Patch('kpis/avisos/:id/leido')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  marcarAvisoLeido(@Param('id', ParseIntPipe) id: number): Promise<AvisoKpiResponse> {
    return this.dashboardService.marcarAvisoLeido(id);
  }

  // ABC-520: KPIs de Logística por chofer o vehículo.
  @Get('kpis/ranking')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerRanking(@Query() query: FiltroRankingDto): Promise<RankingKpisResponse> {
    return this.dashboardService.obtenerRanking(query);
  }

  // ABC-508: serie semanal de un KPI.
  @Get('kpis/:kpi/serie-semanal')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerSerieSemanal(
    @Param('kpi') kpi: string,
    @Query() query: FiltroSerieSemanalDto,
  ): Promise<SerieSemanalKpiResponse> {
    return this.dashboardService.obtenerSerieSemanal(kpi, query);
  }

  // ABC-512: registros detrás de un KPI, con el mismo criterio de su cálculo.
  @Get('kpis/:kpi/detalle')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerDetalleKpi(
    @Param('kpi') kpi: string,
    @Query() query: FiltroDashboardDto,
  ): Promise<DetalleKpiResponse> {
    return this.dashboardService.obtenerDetalleKpi(kpi, query);
  }

  // ABC-516: contrato de datos para los exportadores PDF/Excel de ABC-517.
  @Get('kpis/exportacion/datos')
  @Header('Cache-Control', 'no-store')
  @SetMetadata(PERMISO_LOGISTICA, 'logistica.rutas.consultar')
  obtenerDatosExportacion(@Query() query: FiltroDashboardDto) {
    return this.dashboardService.obtenerDatosExportacion(query);
  }

  // ABC-517: descarga PDF o Excel de los KPIs del periodo.
  @Get('kpis/exportacion/:formato')
  @Header('Cache-Control', 'no-store')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  async exportar(
    @Param('formato', new ParseEnumPipe(FormatoExportacionKpis)) formato: FormatoExportacionKpis,
    @Query() query: FiltroDashboardDto,
  ): Promise<StreamableFile> {
    return exportarKpis(await this.dashboardService.obtenerDatosExportacion(query), formato);
  }

  @Get('kpis')
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerKpis(@Query() query: FiltroDashboardDto): Promise<KpisSemaforoResponse> {
    return this.dashboardService.obtenerKpisConSemaforo(query);
  }

  @Get()
  @SetMetadata(PERMISO_LOGISTICA, PERMISO_CONSULTAR_RUTAS)
  obtenerGeneral(
    @Query() query: FiltroDashboardDto,
  ): Promise<MetricasDashboardLogisticaResponse> {
    return this.dashboardService.obtenerMetricas(query);
  }
}
