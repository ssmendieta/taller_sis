import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { CrearSolicitudesSalida1710000000001 } from '../database/migrations/1710000000001-CrearSolicitudesSalida';
import { CrearBoletasEnvio1710000000002 } from '../database/migrations/1710000000002-CrearBoletasEnvio';
import { CrearRutas1710000000005 } from '../database/migrations/1710000000005-CrearRutas';
import { EstadosDespachoEntrega1710000000006 } from '../database/migrations/1710000000006-EstadosDespachoEntrega';
import { CrearRespaldoRecursosLogisticos1710000000007 } from '../database/migrations/1710000000007-CrearRespaldoRecursosLogisticos';
import { ObservacionesDespachoEntrega1710000000008 } from '../database/migrations/1710000000008-ObservacionesDespachoEntrega';
import { CrearIncidenciasTransporte1710000000009 } from '../database/migrations/1710000000009-CrearIncidenciasTransporte';
import { ProductoUnidadBoleta1710000000013 } from '../database/migrations/1710000000013-ProductoUnidadBoleta';
import { HoraRealEntregaParada1710000000016 } from '../database/migrations/1710000000016-HoraRealEntregaParada';
import { DashboardService } from './dashboard.service';

// ABC-481: verificación de los criterios de aceptación de la HU del tiempo de atención
// con solicitudes de tiempos conocidos sobre PostgreSQL real (esquema temporal).
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

conPostgres('ABC-481: criterios de aceptación del tiempo de atención', () => {
  const schema = `abc481_${process.pid}_${Date.now()}`;
  let admin: DataSource;
  let ds: DataSource;
  let service: DashboardService;

  beforeAll(async () => {
    const connection = {
      type: 'postgres' as const,
      host: process.env.DB_HOST || process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.DB_PORT || process.env.POSTGRES_PORT || '5432'),
      username: process.env.DB_USERNAME || process.env.POSTGRES_USER || 'postgres',
      password: process.env.DB_PASSWORD || process.env.POSTGRES_PASSWORD || 'postgres',
      database: process.env.DB_LOGISTICA_DATABASE || process.env.LOGISTICA_DB || 'logistica_db',
    };
    admin = await new DataSource(connection).initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    ds = await new DataSource({ ...connection, schema, entities: [],
      migrations: [CrearSolicitudesSalida1710000000001, CrearBoletasEnvio1710000000002,
        CrearRutas1710000000005, EstadosDespachoEntrega1710000000006,
        CrearRespaldoRecursosLogisticos1710000000007, ObservacionesDespachoEntrega1710000000008,
        CrearIncidenciasTransporte1710000000009, ProductoUnidadBoleta1710000000013,
        HoraRealEntregaParada1710000000016],
      migrationsTableName: 'migrations_abc481',
      extra: { options: `-c search_path=${schema}` },
    }).initialize();
    await ds.runMigrations();
    service = new DashboardService(ds);
    await sembrar();
  });

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      if (!/^abc481_\d+_\d+$/.test(schema)) throw new Error('Esquema temporal inválido');
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  const id = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0].id as string;

  /** Solicitud con una boleta emitida; si hay hora, se entrega en una ruta despachada. */
  async function solicitud(creada: string, entregada: string | null) {
    const s = await id(`INSERT INTO solicitudes_salida (orden_id,destino_documental,motivo,responsable_usuario_id,creado_en)
      VALUES (1,'Cliente','Aceptación ABC-481',1,$1) RETURNING id`, [creada]);
    const b = await id(`INSERT INTO boletas_envio (solicitud_salida_id,estado,responsable_usuario_id)
      VALUES ($1,'EMITIDA',1) RETURNING id`, [s]);
    const r = await id(`INSERT INTO rutas (fecha_programada,vehiculo_externo_id,chofer_externo_id,
      responsable_usuario_id,estado,despachada_en,despachada_por_usuario_id)
      VALUES ($1::date,'V1','C1',1,'DESPACHADA',$1::timestamptz,1) RETURNING id`, [creada]);
    const p = await id(`INSERT INTO rutas_paradas (ruta_id,secuencia,destino,estado_entrega,
      entrega_actualizada_en,entrega_usuario_id,entregada_en)
      VALUES ($1,1,'Cliente',$2,$3,$4,$5) RETURNING id`,
    [r, entregada ? 'ENTREGADA' : 'PENDIENTE', entregada, entregada ? 1 : null, entregada]);
    await ds.query('INSERT INTO rutas_paradas_boletas (parada_id,boleta_id) VALUES ($1,$2)', [p, b]);
  }

  // Tiempos conocidos (horas desde la solicitud hasta la entrega real):
  //   S1 = 10 h (entregada 10/11), S2 = 20 h (12/11), S3 = 30 h (13/11), S5 = 5 h (20/10).
  //   S4 sigue pendiente: no tiene entrega registrada.
  async function sembrar() {
    await solicitud('2026-11-10T08:00:00Z', '2026-11-10T18:00:00Z');
    await solicitud('2026-11-11T08:00:00Z', '2026-11-12T04:00:00Z');
    await solicitud('2026-11-12T00:00:00Z', '2026-11-13T06:00:00Z');
    await solicitud('2026-11-12T00:00:00Z', null);
    await solicitud('2026-10-20T10:00:00Z', '2026-10-20T15:00:00Z');
  }

  const tiempo = async (filtro = {}) => (await service.obtenerMetricas(filtro)).tiempo_atencion;

  it('CA-01: promedia solo las solicitudes con entrega registrada', async () => {
    // (10 + 20 + 30) / 3 = 20 h; la pendiente S4 no cuenta.
    expect(await tiempo({ desde: '2026-11-01', hasta: '2026-11-30' }))
      .toEqual({ promedio_horas: 20, solicitudes_entregadas: 3, unidad: 'horas' });
    // Todo el historial: (10 + 20 + 30 + 5) / 4 = 16.25 h.
    expect(await tiempo()).toEqual({ promedio_horas: 16.25, solicitudes_entregadas: 4, unidad: 'horas' });
  });

  it('CA-02: el periodo filtra por la entrega real', async () => {
    expect(await tiempo({ desde: '2026-10-01', hasta: '2026-10-31' })).toMatchObject({ promedio_horas: 5, solicitudes_entregadas: 1 });
    expect(await tiempo({ desde: '2026-11-10', hasta: '2026-11-11' })).toMatchObject({ promedio_horas: 10, solicitudes_entregadas: 1 });
    expect(await tiempo({ desde: '2026-11-12' })).toMatchObject({ promedio_horas: 25, solicitudes_entregadas: 2 });
  });

  it('CA-03: un periodo sin entregas devuelve sin datos (null), no cero', async () => {
    expect(await tiempo({ desde: '2026-11-20', hasta: '2026-11-30' }))
      .toEqual({ promedio_horas: null, solicitudes_entregadas: 0, unidad: 'horas' });
  });

  it('el detalle del KPI lista las mismas solicitudes con su valor', async () => {
    const detalle = await service.obtenerDetalleKpi('TIEMPO_ATENCION', { desde: '2026-11-01', hasta: '2026-11-30' });
    expect(detalle.valor).toBe(20);
    expect(detalle.registros.map((r) => r.valor).sort((a, b) => Number(a) - Number(b))).toEqual([10, 20, 30]);
  });
});
