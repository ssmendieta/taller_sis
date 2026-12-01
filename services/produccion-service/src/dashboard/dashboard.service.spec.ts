import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DashboardService } from './dashboard.service';

describe('DashboardService (ABC-324)', () => {
  let service: DashboardService;
  let queryMock: jest.Mock;
  let dataSourceMock: Partial<DataSource>;

  beforeEach(() => {
    queryMock = jest.fn();
    dataSourceMock = {
      query: queryMock,
    };
    service = new DashboardService(dataSourceMock as DataSource);
  });

  describe('Validación de filtros de fechas', () => {
    it('rechaza una fecha "desde" con formato inválido', async () => {
      await expect(
        service.obtenerMetricas({ desde: 'fecha-invalida' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza una fecha "hasta" con formato inválido', async () => {
      await expect(
        service.obtenerMetricas({ hasta: 'no-es-fecha' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza un rango donde "desde" es posterior a "hasta"', async () => {
      await expect(
        service.obtenerMetricas({
          desde: '2026-11-10',
          hasta: '2026-11-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Estado vacío (sin datos)', () => {
    it('devuelve métricas con ceros, sin NaN ni divisiones entre cero cuando la base está vacía', async () => {
      queryMock.mockImplementation(async (sql: string) => {
        if (sql.includes('ordenes_produccion')) {
          return [{
            total: 0,
            pendientes: 0,
            planificadas: 0,
            en_produccion: 0,
            finalizadas: 0,
            canceladas: 0,
            cantidad_solicitada_total: 0,
          }];
        }
        if (sql.includes('resultados_conformes')) {
          return [{ conformes: 0, defectuosos: 0, total: 0 }];
        }
        if (sql.includes('avances_produccion')) {
          return [{ cantidad_producida_total: 0, total_avances: 0 }];
        }
        if (sql.includes('perdidas_materia_prima') && sql.includes('GROUP BY')) {
          return [];
        }
        if (sql.includes('perdidas_materia_prima')) {
          return [{ total_registros: 0, cantidad_total: 0 }];
        }
        if (sql.includes('observaciones_orden')) {
          return [{ observaciones: 0, incidencias: 0, total: 0 }];
        }
        return [];
      });

      const resultado = await service.obtenerMetricas({});

      expect(resultado.periodo.desde).toBeNull();
      expect(resultado.periodo.hasta).toBeNull();

      expect(resultado.resumen).toEqual({
        total_ordenes: 0,
        porcentaje_conformes: 0,
        porcentaje_avance_global: 0,
        total_incidencias: 0,
        total_perdidas: 0,
      });

      expect(resultado.ordenes_por_estado).toEqual({
        PENDIENTE: 0,
        PLANIFICADA: 0,
        EN_PRODUCCION: 0,
        FINALIZADA: 0,
        CANCELADA: 0,
        total: 0,
      });

      expect(resultado.calidad).toEqual({
        unidades_conformes: 0,
        unidades_defectuosas: 0,
        total_evaluado: 0,
        porcentaje_conformes: 0,
        porcentaje_defectuosas: 0,
        fpy: null,
        unidades_conformes_primera: 0,
        unidades_recuperadas: 0,
        porcentaje_conformes_final: null,
      });

      expect(resultado.avance_global).toEqual({
        cantidad_solicitada_total: 0,
        cantidad_producida_total: 0,
        cantidad_pendiente_total: 0,
        porcentaje_avance_global: 0,
        total_registros_avance: 0,
      });

      expect(resultado.perdidas_materia_prima).toEqual({
        total_registros: 0,
        cantidad_total: 0,
        desglose_por_material: [],
      });

      expect(resultado.incidencias).toEqual({
        total_observaciones: 0,
        total_incidencias: 0,
        total: 0,
      });
    });
  });

  describe('Cálculo de indicadores con datos reales de prueba', () => {
    it('calcula los indicadores de órdenes, calidad, avance, pérdidas e incidencias correctamente', async () => {
      queryMock.mockImplementation(async (sql: string) => {
        if (sql.includes('ordenes_produccion')) {
          return [{
            total: 10,
            pendientes: 2,
            planificadas: 1,
            en_produccion: 4,
            finalizadas: 2,
            canceladas: 1,
            cantidad_solicitada_total: 1000,
          }];
        }
        if (sql.includes('resultados_conformes')) {
          return [{ conformes: 920, defectuosos: 80, total: 1000 }];
        }
        if (sql.includes('avances_produccion')) {
          return [{ cantidad_producida_total: 650, total_avances: 8 }];
        }
        if (sql.includes('perdidas_materia_prima') && sql.includes('GROUP BY')) {
          return [
            {
              material_id: '1',
              material_codigo: 'HAR-001',
              material_nombre: 'Harina de Trigo',
              unidad: 'kg',
              cantidad: 15.5,
            },
            {
              material_id: '2',
              material_codigo: 'AZU-001',
              material_nombre: 'Azúcar Refinada',
              unidad: 'kg',
              cantidad: 4.5,
            },
          ];
        }
        if (sql.includes('perdidas_materia_prima')) {
          return [{ total_registros: 3, cantidad_total: 20 }];
        }
        if (sql.includes('observaciones_orden')) {
          return [{ observaciones: 5, incidencias: 3, total: 8 }];
        }
        return [];
      });

      const resultado = await service.obtenerMetricas({
        desde: '2026-10-01',
        hasta: '2026-10-31',
      });

      expect(resultado.periodo).toEqual({
        desde: '2026-10-01',
        hasta: '2026-10-31',
      });

      // Resumen
      expect(resultado.resumen.total_ordenes).toBe(10);
      expect(resultado.resumen.porcentaje_conformes).toBe(92);
      expect(resultado.resumen.porcentaje_avance_global).toBe(65);
      expect(resultado.resumen.total_incidencias).toBe(3);
      expect(resultado.resumen.total_perdidas).toBe(20);

      // Órdenes
      expect(resultado.ordenes_por_estado).toEqual({
        PENDIENTE: 2,
        PLANIFICADA: 1,
        EN_PRODUCCION: 4,
        FINALIZADA: 2,
        CANCELADA: 1,
        total: 10,
      });

      // Calidad: 920 conformes de 1000 = 92%
      expect(resultado.calidad.unidades_conformes).toBe(920);
      expect(resultado.calidad.unidades_defectuosas).toBe(80);
      expect(resultado.calidad.porcentaje_conformes).toBe(92);
      expect(resultado.calidad.porcentaje_defectuosas).toBe(8);

      // Avance: 650 de 1000 = 65%
      expect(resultado.avance_global.cantidad_solicitada_total).toBe(1000);
      expect(resultado.avance_global.cantidad_producida_total).toBe(650);
      expect(resultado.avance_global.cantidad_pendiente_total).toBe(350);
      expect(resultado.avance_global.porcentaje_avance_global).toBe(65);
      expect(resultado.avance_global.total_registros_avance).toBe(8);

      // Pérdidas
      expect(resultado.perdidas_materia_prima.total_registros).toBe(3);
      expect(resultado.perdidas_materia_prima.cantidad_total).toBe(20);
      expect(resultado.perdidas_materia_prima.desglose_por_material).toHaveLength(2);
      expect(resultado.perdidas_materia_prima.desglose_por_material[0].material_codigo).toBe('HAR-001');

      // Incidencias
      expect(resultado.incidencias.total_observaciones).toBe(5);
      expect(resultado.incidencias.total_incidencias).toBe(3);
      expect(resultado.incidencias.total).toBe(8);
    });

    it('aplica los parámetros de fecha correctamente en las consultas SQL', async () => {
      queryMock.mockResolvedValue([]);

      await service.obtenerMetricas({
        desde: '2026-10-01',
        hasta: '2026-10-31',
      });

      expect(queryMock).toHaveBeenCalled();
      const llamadas = queryMock.mock.calls;
      llamadas.forEach((llamada) => {
        const sql = llamada[0] as string;
        const params = llamada[1] as unknown[];
        expect(sql).toContain('WHERE');
        expect(params).toHaveLength(2);
        expect(params[0]).toBeInstanceOf(Date);
        expect(params[1]).toBeInstanceOf(Date);
      });
    });
  });
});

describe('DashboardService: FPY excluyendo reprocesos (ABC-470)', () => {
  const crear = (fila: Record<string, number>) => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) =>
      sql.includes('FROM reprocesos p') ? [fila] : [],
    );
    return { service: new DashboardService({ query } as unknown as DataSource), query };
  };

  it('sin reprocesos: FPY y % final coinciden', async () => {
    const { service } = crear({ conformes_primera: 90, evaluadas: 100, recuperadas: 0 });
    const { calidad } = await service.obtenerMetricas();
    expect(calidad.fpy).toBe(90);
    expect(calidad.porcentaje_conformes_final).toBe(90);
  });

  it('con reprocesos: el FPY no cuenta las recuperadas y difiere del % final', async () => {
    const { service } = crear({ conformes_primera: 80, evaluadas: 100, recuperadas: 10 });
    const { calidad } = await service.obtenerMetricas();
    expect(calidad.fpy).toBe(80);
    expect(calidad.unidades_recuperadas).toBe(10);
    expect(calidad.porcentaje_conformes_final).toBe(90);
    expect(calidad.fpy).not.toBe(calidad.porcentaje_conformes_final);
  });

  it('sin datos: FPY null sin dividir entre cero', async () => {
    const { service } = crear({ conformes_primera: 0, evaluadas: 0, recuperadas: 0 });
    const { calidad } = await service.obtenerMetricas();
    expect(calidad.fpy).toBeNull();
    expect(calidad.porcentaje_conformes_final).toBeNull();
  });

  it('filtro de periodo: pasa las fechas a la consulta del FPY', async () => {
    const { service, query } = crear({ conformes_primera: 5, evaluadas: 10, recuperadas: 0 });
    await service.obtenerMetricas({ desde: '2026-10-01', hasta: '2026-10-31' });
    const llamada = query.mock.calls.find((c) => (c[0] as string).includes('FROM reprocesos p'))!;
    expect(llamada[0]).toContain('r.fecha_hora >= $1');
    expect(llamada[0]).toContain('r.fecha_hora <= $2');
    expect(llamada[1]).toHaveLength(2);
    expect(llamada[1][0]).toBeInstanceOf(Date);
  });
});

describe('DashboardService: tiempo de ciclo promedio (ABC-466)', () => {
  const crear = (fila: Record<string, unknown> | null) => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) =>
      sql.includes('EXTRACT(EPOCH FROM (finalizada_en - iniciada_en))') ? (fila ? [fila] : []) : [],
    );
    return { service: new DashboardService({ query } as unknown as DataSource), query };
  };

  it('una orden finalizada: devuelve su duración en horas redondeada a 2 decimales', async () => {
    const { service } = crear({ ordenes_evaluadas: 1, promedio_horas: '12.5' });
    const { tiempo_ciclo } = await service.obtenerMetricas();
    expect(tiempo_ciclo).toEqual({
      promedio_horas: 12.5,
      ordenes_evaluadas: 1,
      unidad: 'horas',
    });
  });

  it('varias órdenes finalizadas: devuelve el promedio en horas', async () => {
    const { service } = crear({ ordenes_evaluadas: 3, promedio_horas: '24.333333' });
    const { tiempo_ciclo } = await service.obtenerMetricas();
    expect(tiempo_ciclo).toEqual({
      promedio_horas: 24.33,
      ordenes_evaluadas: 3,
      unidad: 'horas',
    });
  });

  it('sin órdenes finalizadas: devuelve promedio_horas null ("sin datos")', async () => {
    const { service } = crear({ ordenes_evaluadas: 0, promedio_horas: null });
    const { tiempo_ciclo } = await service.obtenerMetricas();
    expect(tiempo_ciclo).toEqual({
      promedio_horas: null,
      ordenes_evaluadas: 0,
      unidad: 'horas',
    });
  });

  it('filtro de periodo: filtra por estado FINALIZADA, fechas no nulas y rango finalizada_en', async () => {
    const { service, query } = crear({ ordenes_evaluadas: 2, promedio_horas: '10' });
    await service.obtenerMetricas({ desde: '2026-11-01', hasta: '2026-11-30' });
    const llamada = query.mock.calls.find((c) =>
      (c[0] as string).includes('EXTRACT(EPOCH FROM (finalizada_en - iniciada_en))'),
    )!;
    expect(llamada[0]).toContain("estado = 'FINALIZADA'");
    expect(llamada[0]).toContain('iniciada_en IS NOT NULL');
    expect(llamada[0]).toContain('finalizada_en IS NOT NULL');
    expect(llamada[0]).toContain('finalizada_en >= $1');
    expect(llamada[0]).toContain('finalizada_en <= $2');
    expect(llamada[1]).toHaveLength(2);
    expect(llamada[1][0]).toBeInstanceOf(Date);
    expect(llamada[1][1]).toBeInstanceOf(Date);
  });
});

describe('DashboardService: cumplimiento de fecha (ABC-462)', () => {
  const crear = (fila: Record<string, unknown> | null) => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) =>
      sql.includes('AS a_tiempo') ? (fila ? [fila] : []) : [],
    );
    return { service: new DashboardService({ query } as unknown as DataSource), query };
  };

  it('todas a tiempo: devuelve 100%', async () => {
    const { service } = crear({ total_finalizadas: 4, a_tiempo: 4 });
    const { cumplimiento_fecha } = await service.obtenerMetricas();
    expect(cumplimiento_fecha).toEqual({
      porcentaje: 100,
      a_tiempo: 4,
      total_finalizadas: 4,
      unidad: '%',
    });
  });

  it('combinación a tiempo y tarde: calcula el porcentaje exacto a 2 decimales', async () => {
    const { service } = crear({ total_finalizadas: 3, a_tiempo: 2 });
    const { cumplimiento_fecha } = await service.obtenerMetricas();
    expect(cumplimiento_fecha).toEqual({
      porcentaje: 66.67,
      a_tiempo: 2,
      total_finalizadas: 3,
      unidad: '%',
    });
  });

  it('sin órdenes finalizadas: devuelve porcentaje null ("sin datos")', async () => {
    const { service } = crear({ total_finalizadas: 0, a_tiempo: 0 });
    const { cumplimiento_fecha } = await service.obtenerMetricas();
    expect(cumplimiento_fecha).toEqual({
      porcentaje: null,
      a_tiempo: 0,
      total_finalizadas: 0,
      unidad: '%',
    });
  });

  it('filtro de periodo: filtra por estado FINALIZADA, fechas no nulas y rango finalizada_en', async () => {
    const { service, query } = crear({ total_finalizadas: 2, a_tiempo: 1 });
    await service.obtenerMetricas({ desde: '2026-11-01', hasta: '2026-11-30' });
    const llamada = query.mock.calls.find((c) => (c[0] as string).includes('AS a_tiempo'))!;
    expect(llamada[0]).toContain("estado = 'FINALIZADA'");
    expect(llamada[0]).toContain('finalizada_en IS NOT NULL');
    expect(llamada[0]).toContain('fecha_programada IS NOT NULL');
    // ABC-465: el día de finalización se toma en hora de Bolivia, no en UTC.
    expect(llamada[0]).toContain("(finalizada_en AT TIME ZONE 'America/La_Paz')::date <= fecha_programada");
    expect(llamada[0]).toContain('finalizada_en >= $1');
    expect(llamada[0]).toContain('finalizada_en <= $2');
    expect(llamada[1]).toHaveLength(2);
    expect(llamada[1][0]).toBeInstanceOf(Date);
    expect(llamada[1][1]).toBeInstanceOf(Date);
  });
});

describe('DashboardService: metas de KPI y semáforo (ABC-495)', () => {
  let service: DashboardService;
  let queryMock: jest.Mock;

  const filaMeta = (kpi: string, extra: Record<string, unknown> = {}) => ({
    kpi,
    meta: '95.0000',
    unidad: '%',
    umbral_amarillo_pct: '10.00',
    umbral_rojo_pct: '20.00',
    sentido: 'MAYOR_ES_MEJOR',
    actualizado_por: null,
    actualizado_en: new Date('2026-11-20T10:00:00Z'),
    ...extra,
  });

  beforeEach(() => {
    queryMock = jest.fn();
    service = new DashboardService({ query: queryMock } as unknown as DataSource);
  });

  it('lista las metas y convierte los números', async () => {
    queryMock.mockResolvedValueOnce([filaMeta('FPY')]);
    const metas = await service.listarMetas();
    expect(metas).toEqual([
      expect.objectContaining({ kpi: 'FPY', meta: 95, umbralAmarilloPct: 10, umbralRojoPct: 20 }),
    ]);
  });

  it('responde 404 si el KPI no existe', async () => {
    queryMock.mockResolvedValueOnce([filaMeta('FPY')]);
    await expect(service.obtenerMeta('NO_EXISTE')).rejects.toThrow(NotFoundException);
  });

  it('rechaza guardar un KPI que no es de este servicio', async () => {
    await expect(
      service.guardarMeta('TIEMPO_ATENCION', { meta: 1, umbralAmarilloPct: 1, umbralRojoPct: 2 }, 7),
    ).rejects.toThrow(NotFoundException);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('rechaza umbral rojo menor o igual al amarillo', async () => {
    await expect(
      service.guardarMeta('FPY', { meta: 95, umbralAmarilloPct: 20, umbralRojoPct: 20 }, 7),
    ).rejects.toThrow(BadRequestException);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('guarda la meta con el usuario que edita', async () => {
    queryMock
      .mockResolvedValueOnce([[], 1])
      .mockResolvedValueOnce([filaMeta('FPY', { meta: '90.0000', actualizado_por: '7' })]);
    const res = await service.guardarMeta(
      'FPY',
      { meta: 90, umbralAmarilloPct: 10, umbralRojoPct: 20 },
      7,
    );
    expect(queryMock.mock.calls[0][1]).toEqual(['FPY', 90, 10, 20, 7]);
    expect(res.meta).toBe(90);
    expect(res.actualizadoPor).toBe(7);
  });

  it('permite borrar la meta con null', async () => {
    queryMock
      .mockResolvedValueOnce([[], 1])
      .mockResolvedValueOnce([filaMeta('FPY', { meta: null })]);
    const res = await service.guardarMeta(
      'FPY',
      { meta: null, umbralAmarilloPct: 10, umbralRojoPct: 20 },
      7,
    );
    expect(res.meta).toBeNull();
  });

  it('devuelve los KPIs sin color mientras no haya valor calculado', async () => {
    queryMock
      .mockResolvedValueOnce([filaMeta('MERMA')])
    const res = await service.obtenerKpisConSemaforo();
    expect(res.kpis[0]).toMatchObject({ kpi: 'MERMA', valor: null, color: null });
  });

  it('calcula el valor del FPY y su color (ABC-470)', async () => {
    queryMock
      .mockResolvedValueOnce([filaMeta('FPY')])
      .mockResolvedValueOnce([{ conformes_primera: 96, evaluadas: 100, recuperadas: 2 }]);
    const res = await service.obtenerKpisConSemaforo();
    expect(res.kpis[0]).toMatchObject({ kpi: 'FPY', valor: 96, color: 'VERDE' });
  });

  it('FPY sin evaluadas queda sin valor ni color', async () => {
    queryMock
      .mockResolvedValueOnce([filaMeta('FPY')])
      .mockResolvedValueOnce([{ conformes_primera: 0, evaluadas: 0, recuperadas: 0 }]);
    const res = await service.obtenerKpisConSemaforo();
    expect(res.kpis[0]).toMatchObject({ kpi: 'FPY', valor: null, color: null });
  });

  it.each([
    [96, 'VERDE'],
    [80, 'AMARILLO'],
    [70, 'ROJO'],
  ])('devuelve el color con valor %p → %s', async (valor, color) => {
    class ServicioConValor extends DashboardService {
      protected async obtenerValorKpi(): Promise<number | null> {
        return valor;
      }
    }
    const s = new ServicioConValor({ query: queryMock } as unknown as DataSource);
    queryMock.mockResolvedValueOnce([filaMeta('FPY')]);
    const res = await s.obtenerKpisConSemaforo();
    expect(res.kpis[0].color).toBe(color);
  });

  it('devuelve sin color un KPI sin meta aunque tenga valor', async () => {
    class ServicioConValor extends DashboardService {
      protected async obtenerValorKpi(): Promise<number | null> {
        return 50;
      }
    }
    const s = new ServicioConValor({ query: queryMock } as unknown as DataSource);
    queryMock.mockResolvedValueOnce([filaMeta('FPY', { meta: null })]);
    const res = await s.obtenerKpisConSemaforo();
    expect(res.kpis[0]).toMatchObject({ meta: null, valor: 50, color: null });
  });
});

const KPI = 'FPY';

describe('DashboardService: avisos de KPI en rojo (ABC-500)', () => {
  let ultimoColor: string | null;
  let avisos: { id: number; kpi: string; valor: number; meta: number | null; fecha: Date; leido: boolean }[];
  let valorActual: number | null;
  let queryMock: jest.Mock;
  let service: DashboardService;

  const filaMeta = () => ({
    kpi: KPI,
    meta: '95.0000',
    unidad: '%',
    umbral_amarillo_pct: '10.00',
    umbral_rojo_pct: '20.00',
    sentido: 'MAYOR_ES_MEJOR',
    actualizado_por: null,
    actualizado_en: new Date('2026-11-20T10:00:00Z'),
  });

  beforeEach(() => {
    ultimoColor = null;
    avisos = [];
    valorActual = 96;
    queryMock = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('WITH cambio')) {
        const [kpi, color, valor, meta] = params as [string, string, number, number | null];
        if (ultimoColor !== color) {
          ultimoColor = color;
          if (color === 'ROJO') {
            avisos.push({ id: avisos.length + 1, kpi, valor, meta, fecha: new Date(), leido: false });
          }
        }
        return [];
      }
      if (sql.includes('COUNT(*)')) {
        return [{ total: avisos.filter((a) => !a.leido).length }];
      }
      if (sql.includes('FROM avisos_kpi')) {
        const [, leido] = params as [string[], boolean | null];
        return avisos.filter((a) => leido === null || a.leido === leido);
      }
      if (sql.includes('UPDATE avisos_kpi')) {
        const aviso = avisos.find((a) => a.id === (params as number[])[0]);
        if (aviso) aviso.leido = true;
        return aviso ? [aviso] : [];
      }
      return [filaMeta()];
    });
    class ServicioConValor extends DashboardService {
      protected async obtenerValorKpi(): Promise<number | null> {
        return valorActual;
      }
    }
    service = new ServicioConValor({ query: queryMock } as unknown as DataSource);
  });

  it('verde a rojo: registra un aviso con KPI, valor, meta y sin leer', async () => {
    await service.obtenerKpisConSemaforo();
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ kpi: KPI, valor: 70, meta: 95, leido: false });
  });

  it('rojo sostenido: no genera avisos nuevos', async () => {
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    await service.obtenerKpisConSemaforo();
    valorActual = 65;
    await service.obtenerKpisConSemaforo();
    expect(avisos).toHaveLength(1);
  });

  it('rojo, verde y rojo: avisa de nuevo al volver a rojo', async () => {
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    valorActual = 96;
    await service.obtenerKpisConSemaforo();
    valorActual = 60;
    await service.obtenerKpisConSemaforo();
    expect(avisos).toHaveLength(2);
  });

  it('amarillo no genera aviso', async () => {
    valorActual = 80;
    await service.obtenerKpisConSemaforo();
    expect(avisos).toHaveLength(0);
  });

  it('un KPI sin valor/color no toca el estado ni avisa', async () => {
    valorActual = null;
    await service.obtenerKpisConSemaforo();
    expect(queryMock.mock.calls.some(([sql]) => String(sql).includes('WITH cambio'))).toBe(false);
  });

  it('lista avisos y filtra por leído', async () => {
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    expect(await service.listarAvisos(false)).toHaveLength(1);
    await service.marcarAvisoLeido(1);
    expect(await service.listarAvisos(false)).toHaveLength(0);
    expect(await service.listarAvisos(true)).toHaveLength(1);
    expect((await service.listarAvisos())[0]).toMatchObject({ id: 1, kpi: KPI, leido: true });
  });

  it('marcar como leído un aviso inexistente da NotFound', async () => {
    await expect(service.marcarAvisoLeido(99)).rejects.toThrow(NotFoundException);
  });

  it('no repetición (ABC-526): un KPI en rojo en varios cálculos registra un solo aviso', async () => {
    for (const v of [70, 65, 60, 68, 55]) {
      valorActual = v;
      await service.obtenerKpisConSemaforo();
    }
    expect(avisos).toHaveLength(1);
    expect(await service.contarAvisosSinLeer()).toEqual({ total: 1 });
  });

  it('marcar como leído baja el contador y no se re-avisa mientras siga en rojo (ABC-526)', async () => {
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    expect(await service.contarAvisosSinLeer()).toEqual({ total: 1 });
    await service.marcarAvisoLeido(1);
    expect(await service.contarAvisosSinLeer()).toEqual({ total: 0 });
    valorActual = 62;
    await service.obtenerKpisConSemaforo();
    await service.obtenerKpisConSemaforo();
    expect(avisos).toHaveLength(1);
    expect(await service.contarAvisosSinLeer()).toEqual({ total: 0 });
  });

  it('volver a rojo tras verde crea otro aviso y suma al contador (ABC-526)', async () => {
    valorActual = 70;
    await service.obtenerKpisConSemaforo();
    await service.marcarAvisoLeido(1);
    valorActual = 96;
    await service.obtenerKpisConSemaforo();
    valorActual = 60;
    await service.obtenerKpisConSemaforo();
    expect(await service.contarAvisosSinLeer()).toEqual({ total: 1 });
  });
});

describe('DashboardService: detalle de KPI (ABC-512)', () => {
  const crear = (ordenes: object[], causas: object[]) => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) =>
      sql.includes('AS causa') ? causas : sql.includes('o.codigo') ? ordenes : []);
    return { service: new DashboardService({ query } as unknown as DataSource), query };
  };

  it('FPY: el valor sale de la suma de los registros y las causas suman las defectuosas', async () => {
    const { service } = crear(
      [
        { id: '1', codigo: 'OP-1', estado: 'FINALIZADA', conformes_primera: '80.0000', evaluadas: '100.0000', recuperadas: '0' },
        { id: '2', codigo: 'OP-2', estado: 'EN_PRODUCCION', conformes_primera: '10.0000', evaluadas: '20.0000', recuperadas: '0' },
      ],
      [{ causa: 'Rayado', cantidad: '20' }, { causa: 'Golpe', cantidad: '10' }],
    );
    const res = await service.obtenerDetalleKpi('FPY');
    expect(res).toMatchObject({ disponible: true, valor: 75, unidad: '%', unidades_defectuosas: 30 });
    expect(res.registros).toEqual([
      { tipo: 'ORDEN', id: '1', codigo: 'OP-1', estado: 'FINALIZADA', valor: 80, conformes_primera: 80, evaluadas: 100 },
      { tipo: 'ORDEN', id: '2', codigo: 'OP-2', estado: 'EN_PRODUCCION', valor: 50, conformes_primera: 10, evaluadas: 20 },
    ]);
    expect(res.causas_defecto).toEqual([{ causa: 'Rayado', cantidad: 20 }, { causa: 'Golpe', cantidad: 10 }]);
  });

  it('FPY sin registros: detalle vacío', async () => {
    const { service } = crear([], []);
    expect(await service.obtenerDetalleKpi('FPY', { desde: '2026-01-01' })).toEqual({
      kpi: 'FPY', periodo: { desde: '2026-01-01', hasta: null }, disponible: true, valor: null, unidad: '%',
      registros: [], causas_defecto: [], unidades_defectuosas: 0,
    });
  });

  it('ABC-428: MERMA ya tiene detalle; sin registros en el periodo da valor null', async () => {
    const { service } = crear([], []);
    expect(await service.obtenerDetalleKpi('MERMA')).toMatchObject({ disponible: true, valor: null, unidad: '%', registros: [] });
  });

  it('ABC-428: detalle de MERMA por material con el mismo valor que el KPI', async () => {
    const filas = [
      { origen: 'PERDIDA', material_id: '1', material_codigo: 'MP-1', material_nombre: 'Harina', unidad: 'kg', cantidad: '5' },
      { origen: 'CONSUMO', material_id: '1', material_codigo: 'MP-1', material_nombre: 'Harina', unidad: 'kg', cantidad: '100' },
      { origen: 'PERDIDA', material_id: '2', material_codigo: 'MP-2', material_nombre: 'Azucar', unidad: 'g', cantidad: '3000' },
      { origen: 'CONSUMO', material_id: '2', material_codigo: 'MP-2', material_nombre: 'Azucar', unidad: 'kg', cantidad: '20' },
      { origen: 'PERDIDA', material_id: '3', material_codigo: 'MP-3', material_nombre: 'Aceite', unidad: 'l', cantidad: '2' },
    ];
    const query = jest.fn(async (sql: string) => (sql.includes("'PERDIDA' AS origen") ? filas : []));
    const service = new DashboardService({ query } as unknown as DataSource);
    const detalle = await service.obtenerDetalleKpi('MERMA');
    const metricas = await service.obtenerMetricas();
    // (5 + 3) / (100 + 20) = 6.67 %, el aceite no tiene consumo y no entra al cálculo.
    expect(detalle.valor).toBe(6.67);
    expect(detalle.valor).toBe(metricas.merma.porcentaje);
    expect(detalle.registros).toEqual([
      { tipo: 'MATERIAL', id: '2', codigo: 'MP-2', nombre: 'Azucar', unidad: 'kg', perdida: 3, consumo: 20, valor: 15, motivo: null },
      { tipo: 'MATERIAL', id: '1', codigo: 'MP-1', nombre: 'Harina', unidad: 'kg', perdida: 5, consumo: 100, valor: 5, motivo: null },
      { tipo: 'MATERIAL', id: '3', codigo: 'MP-3', nombre: 'Aceite', unidad: 'l', perdida: 2, consumo: 0, valor: null, motivo: 'SIN_CONSUMO' },
    ]);
  });

  it('KPI inválido da 404 y rango invertido da 400', async () => {
    const { service } = crear([], []);
    await expect(service.obtenerDetalleKpi('USO_CAPACIDAD')).rejects.toThrow(NotFoundException);
    await expect(service.obtenerDetalleKpi('FPY', { desde: '2026-02-01', hasta: '2026-01-01' })).rejects.toThrow(BadRequestException);
  });
});

describe('DashboardService: comparación con periodo anterior (ABC-504)', () => {
  const meta = (kpi: string, sentido: 'MAYOR_ES_MEJOR' | 'MENOR_ES_MEJOR') => ({
    kpi,
    meta: '90',
    unidad: kpi === 'TIEMPO_CICLO' ? 'horas' : '%',
    umbral_amarillo_pct: 10,
    umbral_rojo_pct: 25,
    sentido,
    actualizado_por: null,
    actualizado_en: '2026-11-01T00:00:00Z',
  });

  it('calcula periodo anterior de igual duración y detecta mejora y empeoramiento en ambos sentidos', async () => {
    const queryMock = jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM metas_kpi')) {
        return [
          meta('FPY', 'MAYOR_ES_MEJOR'),
          meta('CUMPLIMIENTO_FECHA', 'MAYOR_ES_MEJOR'),
          meta('TIEMPO_CICLO', 'MENOR_ES_MEJOR'),
          meta('MERMA', 'MENOR_ES_MEJOR'),
        ];
      }
      const esActual = params[0] instanceof Date && params[0].toISOString().startsWith('2026-11-08');
      if (sql.includes('resultados_conformes')) {
        return esActual ? [{ conformes_primera: 95, evaluadas: 100 }] : [{ conformes_primera: 80, evaluadas: 100 }];
      }
      if (sql.includes('fecha_programada')) {
        return esActual ? [{ a_tiempo: 7, total_finalizadas: 10 }] : [{ a_tiempo: 9, total_finalizadas: 10 }];
      }
      if (sql.includes('EXTRACT(EPOCH')) {
        return esActual ? [{ promedio_horas: '12.50', ordenes_evaluadas: 4 }] : [{ promedio_horas: '16.00', ordenes_evaluadas: 4 }];
      }
      return [];
    });

    const service = new DashboardService({ query: queryMock } as unknown as DataSource);
    const res = await service.obtenerKpisConSemaforo({ desde: '2026-11-08', hasta: '2026-11-14' });

    expect(res.kpis[0].comparacion).toEqual({
      valorAnterior: 80,
      variacionAbsoluta: 15,
      variacionPorcentual: 18.75,
      tendencia: 'MEJORA',
      texto: 'mejora',
      periodoAnterior: { desde: '2026-11-01', hasta: '2026-11-07' },
    });
    expect(res.kpis[1].comparacion).toMatchObject({
      valorAnterior: 90,
      variacionAbsoluta: -20,
      tendencia: 'EMPEORA',
      texto: 'empeora',
    });
    expect(res.kpis[2].comparacion).toMatchObject({
      valorAnterior: 16,
      variacionAbsoluta: -3.5,
      tendencia: 'MEJORA',
      texto: 'mejora',
    });
    expect(res.kpis[3].comparacion).toMatchObject({
      valorAnterior: null,
      tendencia: 'SIN_COMPARACION',
      texto: 'sin comparación',
    });
  });

  it('devuelve sin comparación cuando no hay datos en el periodo anterior', async () => {
    const queryMock = jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM metas_kpi')) return [meta('FPY', 'MAYOR_ES_MEJOR')];
      const esActual = params[0] instanceof Date && params[0].toISOString().startsWith('2026-11-08');
      return esActual ? [{ conformes_primera: 90, evaluadas: 100 }] : [{ conformes_primera: 0, evaluadas: 0 }];
    });

    const service = new DashboardService({ query: queryMock } as unknown as DataSource);
    const res = await service.obtenerKpisConSemaforo({ desde: '2026-11-08', hasta: '2026-11-14' });

    expect(res.kpis[0].comparacion).toMatchObject({
      valorAnterior: null,
      variacionAbsoluta: null,
      tendencia: 'SIN_COMPARACION',
      texto: 'sin comparación',
    });
  });
});

describe('DashboardService: serie semanal (ABC-508)', () => {
  it('devuelve 8 semanas por defecto en orden cronológico y null en semanas sin datos', async () => {
    const queryMock = jest.fn(async (_sql: string, params: unknown[] = []) => {
      const desde = params[0] instanceof Date ? params[0].toISOString().slice(0, 10) : '';
      if (desde === '2026-11-23') return [{ conformes_primera: 9, evaluadas: 10 }];
      return [{ conformes_primera: 0, evaluadas: 0 }];
    });
    const service = new DashboardService({ query: queryMock } as unknown as DataSource);
    const serie = await service.obtenerSerieSemanal('FPY', { hasta: '2026-11-29' });

    expect(serie.kpi).toBe('FPY');
    expect(serie.unidad).toBe('%');
    expect(serie.semanas).toBe(8);
    expect(serie.puntos).toHaveLength(8);
    expect(serie.puntos[0].desde < serie.puntos[7].desde).toBe(true);
    expect(serie.puntos[7]).toMatchObject({ desde: '2026-11-23', hasta: '2026-11-29', valor: 90 });
    expect(serie.puntos[6].valor).toBeNull();
  });

  it('rechaza KPI inválido con 404 y respeta semanas personalizadas', async () => {
    const service = new DashboardService({ query: jest.fn(async () => []) } as unknown as DataSource);
    await expect(service.obtenerSerieSemanal('INEXISTENTE')).rejects.toThrow(NotFoundException);
    const serie = await service.obtenerSerieSemanal('TIEMPO_CICLO', { semanas: 4, hasta: '2026-11-29' });
    expect(serie.unidad).toBe('horas');
    expect(serie.puntos).toHaveLength(4);
    expect(serie.puntos.every((p) => p.valor === null)).toBe(true);
  });
});

describe('ABC-474: merma de materia prima frente al consumo real (ABC-419)', () => {
  const SQL_MERMA = "'PERDIDA' AS origen";
  const fila = (origen: 'PERDIDA' | 'CONSUMO', material: string, cantidad: string, unidad = 'kg') => ({
    origen, material_id: material, material_codigo: `MP-${material}`, material_nombre: `Material ${material}`, unidad, cantidad,
  });
  const crear = (filas: unknown[]) => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) => (sql.includes(SQL_MERMA) ? filas : []));
    return { service: new DashboardService({ query } as unknown as DataSource), query };
  };
  const merma = async (filas: unknown[], filtro = {}) => (await crear(filas).service.obtenerMetricas(filtro)).merma;

  it('con pérdidas: merma / consumo real del periodo', async () => {
    // 5 kg perdidos de 100 kg consumidos = 5 %.
    expect(await merma([fila('PERDIDA', '1', '5.0000'), fila('CONSUMO', '1', '100.0000')])).toEqual({
      porcentaje: 5,
      materiales_con_consumo: 1,
      materiales_sin_consumo: 0,
      por_material: [{
        material_id: '1', material_codigo: 'MP-1', material_nombre: 'Material 1', magnitud: 'MASA',
        unidad: 'kg', perdida: 5, consumo: 100, porcentaje: 5, motivo: null,
      }],
      unidad: '%',
    });
  });

  it('suma las pérdidas y consumos de varios materiales de la misma magnitud', async () => {
    const m = await merma([
      fila('PERDIDA', '1', '5'), fila('CONSUMO', '1', '100'),
      fila('PERDIDA', '2', '3'), fila('CONSUMO', '2', '60'),
    ]);
    expect(m.porcentaje).toBe(5);
    expect(m.materiales_con_consumo).toBe(2);
    // (2 + 1) / (40 + 80) = 2.5 %, no el promedio de 5 % y 1.25 % (3.13 %).
    expect((await merma([
      fila('PERDIDA', '1', '2'), fila('CONSUMO', '1', '40'),
      fila('PERDIDA', '2', '1'), fila('CONSUMO', '2', '80'),
    ])).porcentaje).toBe(2.5);
  });

  it('sin pérdidas: 0 %, que es un valor válido y no "sin datos"', async () => {
    const m = await merma([fila('CONSUMO', '1', '100')]);
    expect(m.porcentaje).toBe(0);
    expect(m.por_material[0]).toMatchObject({ perdida: 0, consumo: 100, porcentaje: 0 });
  });

  it('sin consumo: "sin datos" (null), sin dividir por cero', async () => {
    expect(await merma([])).toEqual({
      porcentaje: null, materiales_con_consumo: 0, materiales_sin_consumo: 0, por_material: [], unidad: '%',
    });
    // Hay pérdidas pero ningún consumo: tampoco se divide.
    const m = await merma([fila('PERDIDA', '1', '5')]);
    expect(m.porcentaje).toBeNull();
    expect(m.materiales_sin_consumo).toBe(1);
    expect(m.por_material[0]).toMatchObject({ perdida: 5, consumo: 0, porcentaje: null, motivo: 'SIN_CONSUMO' });
  });

  it('una pérdida sin consumo comparable no altera la merma de los demás materiales', async () => {
    const m = await merma([fila('PERDIDA', '1', '5'), fila('CONSUMO', '1', '100'), fila('PERDIDA', '2', '50')]);
    expect(m.porcentaje).toBe(5);
    expect(m.por_material.map((x) => [x.material_id, x.porcentaje, x.motivo])).toEqual([['1', 5, null], ['2', null, 'SIN_CONSUMO']]);
  });

  it('unidades compatibles: convierte g a kg, ml a l, cm a m y docena a unidades', async () => {
    // 500 g perdidos de 10 kg consumidos = 5 %.
    expect((await merma([fila('PERDIDA', '1', '500', 'g'), fila('CONSUMO', '1', '10', 'kg')])).por_material[0])
      .toMatchObject({ unidad: 'kg', perdida: 0.5, consumo: 10, porcentaje: 5 });
    expect((await merma([fila('PERDIDA', '1', '250', 'ml'), fila('CONSUMO', '1', '5', 'l')])).porcentaje).toBe(5);
    expect((await merma([fila('PERDIDA', '1', '10', 'cm'), fila('CONSUMO', '1', '2', 'm')])).porcentaje).toBe(5);
    expect((await merma([fila('PERDIDA', '1', '6', 'unidad'), fila('CONSUMO', '1', '10', 'docena')])).porcentaje).toBe(5);
  });

  it('no suma magnitudes distintas: kg y litros se calculan por separado y se promedian', async () => {
    // Masa: 5 / 100 = 5 %. Volumen: 2 / 10 = 20 %. KPI = (5 + 20) / 2 = 12.5 %.
    const m = await merma([
      fila('PERDIDA', '1', '5', 'kg'), fila('CONSUMO', '1', '100', 'kg'),
      fila('PERDIDA', '2', '2', 'l'), fila('CONSUMO', '2', '10', 'l'),
    ]);
    expect(m.porcentaje).toBe(12.5);
    expect(m.por_material.map((x) => [x.unidad, x.porcentaje])).toEqual([['l', 20], ['kg', 5]]);
    // Caja no se convierte a unidades: la pérdida en cajas no tiene consumo comparable.
    const c = await merma([fila('PERDIDA', '1', '1', 'caja'), fila('CONSUMO', '1', '10', 'unidad')]);
    expect(c.porcentaje).toBe(0);
    expect(c.por_material.find((x) => x.unidad === 'caja')).toMatchObject({ motivo: 'SIN_CONSUMO' });
  });

  it('filtro de periodo: aplica los límites UTC a pérdidas y consumos, incluidos los filtros abiertos', async () => {
    for (const [filtro, esperado] of [
      [{}, [null, null]],
      [{ desde: '2026-11-01', hasta: '2026-11-30' }, [new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T23:59:59.999Z')]],
      [{ desde: '2026-11-01' }, [new Date('2026-11-01T00:00:00Z'), null]],
      [{ hasta: '2026-11-30' }, [null, new Date('2026-11-30T23:59:59.999Z')]],
    ] as const) {
      const { service, query } = crear([]);
      await service.obtenerMetricas(filtro);
      const [sql, params] = query.mock.calls.find(([s]) => s.includes(SQL_MERMA))!;
      expect(params).toEqual(esperado);
      expect(sql).toContain('FROM perdidas_materia_prima p');
      expect(sql).toContain('FROM consumos_material c');
      expect(sql).toContain('p.fecha_hora >= $1::timestamptz');
      expect(sql).toContain('c.fecha_hora <= $2::timestamptz');
    }
  });

  it('filtro de periodo inválido (desde > hasta) se rechaza', async () => {
    await expect(crear([]).service.obtenerMetricas({ desde: '2026-11-30', hasta: '2026-11-01' }))
      .rejects.toThrow(BadRequestException);
  });

  it('el semáforo del KPI MERMA usa el mismo valor que el dashboard', async () => {
    const filas = [fila('PERDIDA', '1', '8'), fila('CONSUMO', '1', '100')];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM metas_kpi')) return [{ kpi: 'MERMA', meta: '5', unidad: '%', sentido: 'MENOR_ES_MEJOR',
        umbral_amarillo_pct: 10, umbral_rojo_pct: 20, actualizado_en: '2026-11-01T00:00:00Z', actualizado_por: null }];
      return sql.includes(SQL_MERMA) ? filas : [];
    });
    const service = new DashboardService({ query } as unknown as DataSource);
    expect((await service.obtenerMetricas()).merma.porcentaje).toBe(8);
    expect((await service.obtenerKpisConSemaforo()).kpis[0]).toMatchObject({ kpi: 'MERMA', valor: 8, color: 'ROJO' });
  });
});
