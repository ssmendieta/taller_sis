import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../database/data-source';
import { PermisoProduccionGuard } from '../auth/permiso-produccion.guard';
import { DemandaController } from '../demanda/demanda.controller';
import { DemandaService } from '../demanda/demanda.service';
import { Demanda } from '../demanda/entities/demanda.entity';
import { Lote } from '../lotes/entities/lote.entity';
import { EventoOutbox } from '../integraciones/outbox/entities/evento-outbox.entity';
import { MaterialCalculationService } from '../material-calculation/material-calculation.service';
import { Inventario } from '../inventario/entities/inventario.entity';
import { Material } from '../materiales/entities/material.entity';
import { Receta } from '../recetas/entities/receta.entity';
import { RecetaMaterial } from '../recetas/entities/receta-material.entity';
import { RecetasService } from '../recetas/recetas.service';
import { HistorialEstadoOrden } from './entities/historial-estado-orden.entity';
import { OrdenProduccion } from './entities/orden-produccion.entity';
import { OrdenesController } from './ordenes.controller';
import { OrdenesService } from './ordenes.service';

// ABC-448: verificación de los criterios de aceptación de ABC-412 (crear orden desde una
// demanda planificable) por HTTP, con el guard de permisos real y PostgreSQL real con todas
// las migraciones. Solo se simula la respuesta de Auth (/me) con los permisos de cada rol.
const describeReal = process.env.ORDENES_DB_REAL === '1' ? describe : describe.skip;

// Permisos de cada rol tal como quedan tras todas las migraciones de Auth (auth_db real).
// Solo "Encargado de Producción" tiene ordenes.crear.
const ROLES: Record<string, string[]> = {
  'Encargado de Producción': ['calidad.registrar_conformes', 'materiales.calcular', 'materiales.consultar_disponibilidad',
    'materiales.registrar_consumo', 'materiales.solicitar', 'ordenes.cambiar_estado', 'ordenes.consultar', 'ordenes.crear',
    'ordenes.finalizar_cancelar', 'ordenes.iniciar', 'ordenes.registrar_avance', 'recetas.gestionar'],
  Supervisor: ['kpis.metas.gestionar', 'logistica.boletas.consultar', 'logistica.rutas.consultar',
    'logistica.solicitudes.consultar', 'ordenes.consultar'],
  'Encargado de Logística': ['logistica.boletas.consultar', 'logistica.boletas.gestionar', 'logistica.rutas.consultar',
    'logistica.rutas.gestionar', 'logistica.solicitudes.consultar', 'logistica.solicitudes.gestionar', 'ordenes.consultar'],
  Administrador: ['auditoria.consultar', 'calidad.registrar_conformes', 'integraciones.reintentar',
    'materiales.registrar_consumo', 'roles_permisos.gestionar', 'usuarios.gestionar'],
};

describeReal('ABC-448: criterios de aceptación de crear orden desde demanda (ABC-412)', () => {
  const schema = `abc448_${process.pid}_${Date.now()}`;
  let admin: DataSource;
  let ds: DataSource;
  let app: INestApplication;
  let base: string;
  let rol: string;
  const httpFetch = global.fetch;

  beforeAll(async () => {
    const conexion = AppDataSource.options as PostgresConnectionOptions;
    admin = await new DataSource({ ...conexion, migrations: [] }).initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const opciones = { ...conexion, schema, extra: { options: `-c search_path=${schema}` } };
    ds = await new DataSource(opciones).initialize();
    await ds.runMigrations();
    await ds.query(`INSERT INTO recetas (producto_codigo, producto_nombre) VALUES ('PAN', 'Pan'), ('TORTA', 'Torta')`);

    const modulo = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({ ...opciones, migrations: [], migrationsRun: false }),
        TypeOrmModule.forFeature([OrdenProduccion, HistorialEstadoOrden, Inventario, Receta, RecetaMaterial,
          Material, Demanda, Lote, EventoOutbox]),
      ],
      controllers: [OrdenesController, DemandaController],
      providers: [OrdenesService, RecetasService, DemandaService, PermisoProduccionGuard,
        { provide: MaterialCalculationService, useValue: {} }],
    }).compile();
    app = modulo.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  }, 60000);

  afterAll(async () => {
    await app?.close();
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      if (!/^abc448_\d+_\d+$/.test(schema)) throw new Error('Esquema temporal inválido');
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  beforeEach(() => {
    rol = 'Encargado de Producción';
    // Auth simulado: /me devuelve la identidad y los permisos del rol elegido.
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      id: '42', nombre: 'Ana Pérez', rol, permisos: ROLES[rol].map((codigo) => ({ codigo })),
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  });

  afterEach(() => jest.restoreAllMocks());

  async function demanda(items: Array<[string, string]>, estado = 'CONFIRMADA', fecha = '2099-12-05') {
    const [d] = await ds.query(
      `INSERT INTO demandas (origen, demanda_externa_id, fecha_requerida, estado, event_id, correlation_id, contenido_hash, confirmada_en)
       VALUES ('VENTAS', $1, $2, $3::varchar, $4, $5, $6, CASE WHEN $3::varchar = 'CONFIRMADA' THEN NOW() END)
       RETURNING id::text AS id`,
      [`PED-${randomUUID().slice(0, 8)}`, fecha, estado, randomUUID(), randomUUID(), 'a'.repeat(64)],
    );
    for (const [producto, cantidad] of items) {
      await ds.query(`INSERT INTO demandas_items (demanda_id, producto_codigo, cantidad, unidad) VALUES ($1, $2, $3, 'unidad')`,
        [d.id, producto, cantidad]);
    }
    return d.id as string;
  }

  async function crearOrden(demandaId: string, body: Record<string, unknown> = {}, conSesion = true) {
    const r = await httpFetch(`${base}/ordenes/desde-demanda/${demandaId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(conSesion ? { Authorization: 'Bearer prueba' } : {}) },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  }

  async function planificables(): Promise<string[]> {
    const r = await httpFetch(`${base}/demandas/planificables?limit=100`, { headers: { Authorization: 'Bearer prueba' } });
    expect(r.status).toBe(200);
    return (await r.json()).items.map((d: { id: string }) => String(d.id));
  }

  const ordenesDe = (demandaId: string) => ds.query(
    `SELECT o.id::text AS id, o.codigo, r.producto_codigo, o.cantidad_solicitada::text AS cantidad,
            TO_CHAR(o.fecha_programada, 'YYYY-MM-DD') AS fecha, o.estado, o.demanda_id::text AS demanda_id,
            o.responsable_usuario_id::text AS responsable
       FROM ordenes_produccion o INNER JOIN recetas r ON r.id = o.receta_id
      WHERE o.demanda_id = $1 ORDER BY o.id`, [demandaId]);

  it('CA-01 y CA-02: la orden hereda producto, cantidad y fecha requerida y queda vinculada a la demanda', async () => {
    const id = await demanda([['PAN', '12.5000']]);
    const r = await crearOrden(id);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ estado: 'PENDIENTE', fecha_programada: '2099-12-05' });
    expect(Number(r.body.cantidad)).toBe(12.5);
    expect(await ordenesDe(id)).toEqual([{
      id: String(r.body.id), codigo: r.body.codigo, producto_codigo: 'PAN', cantidad: '12.5000',
      fecha: '2099-12-05', estado: 'PENDIENTE', demanda_id: id, responsable: '42',
    }]);
  });

  it('CA-01: con varios productos se elige el producto y cada orden hereda sus propios datos', async () => {
    const id = await demanda([['PAN', '10'], ['TORTA', '3.25']], 'CONFIRMADA', '2099-12-20');
    expect((await crearOrden(id)).status).toBe(400);
    expect((await crearOrden(id, { producto_codigo: 'PASTEL' })).status).toBe(404);
    expect((await crearOrden(id, { producto_codigo: 'TORTA' })).status).toBe(201);
    expect((await crearOrden(id, { producto_codigo: 'PAN' })).status).toBe(201);
    expect((await ordenesDe(id)).map((o: any) => [o.producto_codigo, o.cantidad, o.fecha]))
      .toEqual([['TORTA', '3.2500', '2099-12-20'], ['PAN', '10.0000', '2099-12-20']]);
  });

  it('CA-03: la demanda deja de ser planificable cuando todos sus productos tienen orden', async () => {
    const simple = await demanda([['PAN', '5']]);
    const doble = await demanda([['PAN', '5'], ['TORTA', '5']]);
    expect(await planificables()).toEqual(expect.arrayContaining([simple, doble]));

    await crearOrden(simple);
    await crearOrden(doble, { producto_codigo: 'PAN' });
    let lista = await planificables();
    expect(lista).not.toContain(simple);
    expect(lista).toContain(doble); // aún le falta TORTA

    await crearOrden(doble, { producto_codigo: 'TORTA' });
    lista = await planificables();
    expect(lista).not.toContain(doble);
  });

  it('CA-03: una demanda solo recibida (no confirmada) no es planificable ni admite orden', async () => {
    const id = await demanda([['PAN', '5']], 'RECIBIDA');
    expect(await planificables()).not.toContain(id);
    const r = await crearOrden(id);
    expect(r.status).toBe(409);
    expect(r.body.message).toBe('Solo se pueden crear órdenes desde demandas confirmadas');
    expect(await ordenesDe(id)).toHaveLength(0);
  });

  it('CA-04: un segundo intento se rechaza con 409 y un mensaje claro, sin crear otra orden', async () => {
    const id = await demanda([['PAN', '8']]);
    const primera = await crearOrden(id);
    const segunda = await crearOrden(id);
    expect(segunda.status).toBe(409);
    expect(segunda.body.message).toBe(`La demanda ${id} ya tiene la orden ${primera.body.codigo} para el producto 'PAN'`);
    expect(segunda.body.ordenId).toBe(String(primera.body.id));
    expect(await ordenesDe(id)).toHaveLength(1);
  });

  it('CA-04: dos solicitudes simultáneas crean una sola orden y la otra recibe 409', async () => {
    for (let intento = 0; intento < 3; intento += 1) {
      const id = await demanda([['PAN', '4']]);
      const respuestas = await Promise.all([crearOrden(id), crearOrden(id), crearOrden(id)]);
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await ordenesDe(id)).toHaveLength(1);
    }
  });

  it('CA-04: cancelar la orden libera el producto y permite crear una nueva', async () => {
    const id = await demanda([['PAN', '6']]);
    const primera = await crearOrden(id);
    await ds.query(`UPDATE ordenes_produccion SET estado = 'CANCELADA', cancelada_en = NOW() WHERE id = $1`, [primera.body.id]);
    expect(await planificables()).toContain(id);
    expect((await crearOrden(id)).status).toBe(201);
  });

  it.each(['Supervisor', 'Encargado de Logística', 'Administrador'])('CA-05: %s (sin ordenes.crear) recibe 403 y no se crea la orden', async (otroRol) => {
    const id = await demanda([['PAN', '2']]);
    rol = otroRol;
    const r = await crearOrden(id);
    expect(r.status).toBe(403);
    expect(await ordenesDe(id)).toHaveLength(0);
    rol = 'Encargado de Producción';
    expect(await planificables()).toContain(id);
  });

  it('CA-05: sin sesión responde 401 y no se crea la orden', async () => {
    const id = await demanda([['PAN', '2']]);
    const r = await crearOrden(id, {}, false);
    expect(r.status).toBe(401);
    expect(await ordenesDe(id)).toHaveLength(0);
  });
});
