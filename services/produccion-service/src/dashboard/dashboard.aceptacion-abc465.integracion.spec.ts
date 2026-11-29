import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../database/data-source';
import { DashboardService } from './dashboard.service';

// ABC-465: verificación de los criterios de aceptación de ABC-416 (órdenes finalizadas
// hasta su fecha requerida) con órdenes de fechas conocidas sobre PostgreSQL real, con
// todas las migraciones de Producción en un esquema temporal.
const describeReal = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

describeReal('ABC-465: criterios de aceptación del cumplimiento de fecha requerida', () => {
  const schema = `abc465_${process.pid}_${Date.now()}`;
  let admin: DataSource;
  let ds: DataSource;
  let service: DashboardService;

  beforeAll(async () => {
    const conexion = AppDataSource.options as PostgresConnectionOptions;
    admin = await new DataSource({ ...conexion, migrations: [] }).initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    ds = await new DataSource({ ...conexion, schema, extra: { options: `-c search_path=${schema}` } }).initialize();
    await ds.runMigrations();
    await ds.query(`INSERT INTO recetas (producto_codigo, producto_nombre) VALUES ('PAN', 'Pan')`);
    await sembrar();
    service = new DashboardService(ds);
  }, 60000);

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      if (!/^abc465_\d+_\d+$/.test(schema)) throw new Error('Esquema temporal inválido');
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  async function orden(codigo: string, estado: string, fechaRequerida: string, finalizada: string | null) {
    await ds.query(
      `INSERT INTO ordenes_produccion (codigo, receta_id, cantidad_solicitada, fecha_programada, estado, responsable_usuario_id,
         iniciada_en, finalizada_en, cancelada_en)
       SELECT $1, id, 10, $2::date, $3::varchar, 7,
              CASE WHEN $3::varchar IN ('EN_PRODUCCION', 'FINALIZADA') THEN $2::date - 3 END, $4::timestamptz,
              CASE WHEN $3::varchar = 'CANCELADA' THEN NOW() END
         FROM recetas WHERE producto_codigo = 'PAN'`,
      [codigo, fechaRequerida, estado, finalizada],
    );
  }

  // Fecha requerida (fecha_programada heredada de la demanda, ABC-412) y finalización real.
  async function sembrar() {
    await orden('OP-ANTES', 'FINALIZADA', '2026-11-10', '2026-11-08T14:00:00Z'); //    a tiempo (2 días antes)
    await orden('OP-MISMO-DIA', 'FINALIZADA', '2026-11-10', '2026-11-10T15:00:00Z'); // a tiempo (el mismo día)
    await orden('OP-TARDE-1', 'FINALIZADA', '2026-11-10', '2026-11-12T15:00:00Z'); //  tarde
    await orden('OP-A-TIEMPO', 'FINALIZADA', '2026-11-15', '2026-11-14T15:00:00Z'); // a tiempo
    await orden('OP-TARDE-2', 'FINALIZADA', '2026-11-15', '2026-11-20T15:00:00Z'); //  tarde
    await orden('OP-OCTUBRE', 'FINALIZADA', '2026-10-05', '2026-10-04T15:00:00Z'); //  a tiempo, otro mes
    await orden('OP-EN-CURSO', 'EN_PRODUCCION', '2026-11-01', null); //                  no finalizada: no cuenta
    await orden('OP-CANCELADA', 'CANCELADA', '2026-11-01', null); //                     cancelada: no cuenta
  }

  const cumplimiento = async (filtro = {}) => (await service.obtenerMetricas(filtro)).cumplimiento_fecha;

  it('CA-01: compara la finalización con la fecha requerida de cada orden finalizada', async () => {
    // Noviembre: a tiempo OP-ANTES, OP-MISMO-DIA, OP-A-TIEMPO; tarde OP-TARDE-1, OP-TARDE-2 → 3/5.
    expect(await cumplimiento({ desde: '2026-11-01', hasta: '2026-11-30' }))
      .toEqual({ porcentaje: 60, a_tiempo: 3, total_finalizadas: 5, unidad: '%' });
    // Todo el historial (+ OP-OCTUBRE a tiempo) → 4/6. En curso y cancelada no cuentan.
    expect(await cumplimiento()).toEqual({ porcentaje: 66.67, a_tiempo: 4, total_finalizadas: 6, unidad: '%' });
  });

  it('CA-01: el detalle del KPI clasifica cada orden igual que el porcentaje', async () => {
    const detalle = await service.obtenerDetalleKpi('CUMPLIMIENTO_FECHA', { desde: '2026-11-01', hasta: '2026-11-30' });
    expect(detalle.valor).toBe(60);
    expect(Object.fromEntries(detalle.registros.map((r: any) => [r.codigo, r.a_tiempo]))).toEqual({
      'OP-ANTES': true, 'OP-MISMO-DIA': true, 'OP-TARDE-1': false, 'OP-A-TIEMPO': true, 'OP-TARDE-2': false,
    });
  });

  it('CA-02: el periodo filtra por la fecha de finalización', async () => {
    expect(await cumplimiento({ desde: '2026-10-01', hasta: '2026-10-31' }))
      .toMatchObject({ porcentaje: 100, a_tiempo: 1, total_finalizadas: 1 });
    expect(await cumplimiento({ desde: '2026-11-13', hasta: '2026-11-30' }))
      .toMatchObject({ porcentaje: 50, a_tiempo: 1, total_finalizadas: 2 });
    expect(await cumplimiento({ hasta: '2026-11-10' }))
      .toMatchObject({ porcentaje: 100, a_tiempo: 3, total_finalizadas: 3 });
  });

  it('CA-03: sin órdenes finalizadas en el periodo es "sin datos" (null), no 0 %', async () => {
    expect(await cumplimiento({ desde: '2026-12-01', hasta: '2026-12-31' }))
      .toEqual({ porcentaje: null, a_tiempo: 0, total_finalizadas: 0, unidad: '%' });
  });

  it('CA-03: si todas las finalizadas llegaron tarde es 0 %, que sí es un dato', async () => {
    expect(await cumplimiento({ desde: '2026-11-12', hasta: '2026-11-12' }))
      .toEqual({ porcentaje: 0, a_tiempo: 0, total_finalizadas: 1, unidad: '%' });
  });

  it('CA-01: el día de finalización se toma en hora de Bolivia (20:00 a 23:59 del día requerido es a tiempo)', async () => {
    // En UTC estas dos primeras ya son el 16/01; en Bolivia (UTC-4) siguen siendo el 15/01.
    await orden('OP-NOCHE-20H', 'FINALIZADA', '2027-01-15', '2027-01-15T20:00:00-04:00');
    await orden('OP-NOCHE-2330', 'FINALIZADA', '2027-01-15', '2027-01-15T23:30:00-04:00');
    await orden('OP-MADRUGADA', 'FINALIZADA', '2027-01-15', '2027-01-16T00:30:00-04:00'); // ya es el día siguiente
    try {
      const filtro = { desde: '2027-01-15', hasta: '2027-01-16' };
      expect(await cumplimiento(filtro)).toEqual({ porcentaje: 66.67, a_tiempo: 2, total_finalizadas: 3, unidad: '%' });
      const detalle = await service.obtenerDetalleKpi('CUMPLIMIENTO_FECHA', filtro);
      expect(Object.fromEntries(detalle.registros.map((r: any) => [r.codigo, r.a_tiempo])))
        .toEqual({ 'OP-NOCHE-20H': true, 'OP-NOCHE-2330': true, 'OP-MADRUGADA': false });
    } finally {
      await ds.query(`DELETE FROM ordenes_produccion WHERE codigo IN ('OP-NOCHE-20H', 'OP-NOCHE-2330', 'OP-MADRUGADA')`);
    }
  });

  it('el semáforo del KPI usa el mismo cálculo (todo el historial)', async () => {
    const kpi = (await service.obtenerKpisConSemaforo()).kpis.find((k) => k.kpi === 'CUMPLIMIENTO_FECHA');
    expect(kpi?.valor).toBe(66.67);
  });
});
