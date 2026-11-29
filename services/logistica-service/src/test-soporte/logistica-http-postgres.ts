import 'reflect-metadata';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../database/data-source';
import { PermisoLogisticaGuard } from '../auth/permiso-logistica.guard';
import { DashboardController } from '../dashboard/dashboard.controller';
import { DashboardService } from '../dashboard/dashboard.service';
import { DespachoController } from '../despacho/despacho.controller';
import { DespachoService } from '../despacho/despacho.service';
import { EVENTOS_DESPACHO } from '../despacho/eventos-despacho';
import { HistorialController } from '../historial/historial.controller';
import { HistorialService } from '../historial/historial.service';
import { RutasController } from '../rutas/rutas.controller';
import { RutasService } from '../rutas/rutas.service';
import { Ruta } from '../rutas/entities/ruta.entity';
import { IncidenciasController } from '../incidencias/incidencias.controller';
import { IncidenciasService } from '../incidencias/incidencias.service';

// Solo pruebas: PostgreSQL aislado y endpoints reales. Auth es un servidor HTTP
// controlado; se ejecuta el guard real, sin alterar cuentas o permisos compartidos.
export async function crearEntornoLogistica(clave: '457' | '503' | '509' | '516' | '487' | '486', consultasDeRuta = false) {
  const schema = `abc${clave}_${process.pid}_${Date.now()}`;
  const opciones = AppDataSource.options as PostgresConnectionOptions;
  const admin = await new DataSource({ ...opciones, entities: [], migrations: [] }).initialize();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const ds = await new DataSource({ ...opciones, schema,
    extra: { options: `-c search_path=${schema}` },
  }).initialize();
  await ds.runMigrations();

  const authAnterior = process.env.AUTH_SERVICE_URL;
  const auth: Server = createServer((req, res) => {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!['gestion', 'lectura', 'sin-permiso'].includes(token || '')) {
      res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{}'); return;
    }
    const permisos = token === 'gestion'
      ? ['logistica.rutas.gestionar', 'logistica.rutas.consultar']
      : token === 'lectura' ? ['logistica.rutas.consultar'] : [];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id: '42', permisos }));
  });
  await new Promise<void>((resolve) => auth.listen(0, '127.0.0.1', resolve));
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;

  const modulo = await Test.createTestingModule({
    controllers: [DespachoController, HistorialController, DashboardController,
      ...(consultasDeRuta ? [RutasController, IncidenciasController] : [])],
    providers: [DespachoService, HistorialService, DashboardService, PermisoLogisticaGuard,
      { provide: DataSource, useValue: ds },
      // Estas consultas son reales; no se prueban asignación ni comunicación con el ERP.
      ...(consultasDeRuta ? [
        { provide: RutasService, useValue: new RutasService(ds.getRepository(Ruta), ds, {} as any) },
        { provide: IncidenciasService, useValue: new IncidenciasService(ds, {} as any) },
      ] : []),
      { provide: EVENTOS_DESPACHO, useValue: { registrarDespacho: async () => undefined } }],
  }).compile();
  const app: INestApplication = modulo.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const request = async (ruta: string, { method = 'GET', token = 'gestion', body }: {
    method?: string; token?: string | null; body?: unknown;
  } = {}) => {
    const response = await fetch(`${base}${ruta}`, { method, headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };

  const id = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0].id as string;
  async function sembrar(fechaProgramada = '2099-01-01') {
    const solicitud = await id(`INSERT INTO solicitudes_salida (orden_id,destino_documental,motivo,
      responsable_usuario_id,creado_en) VALUES (1,'Destino','Aceptación',42,'2000-12-30T00:00:00Z') RETURNING id`);
    const boleta = await id(`INSERT INTO boletas_envio (solicitud_salida_id,estado,responsable_usuario_id)
      VALUES ($1,'EMITIDA',42) RETURNING id`, [solicitud]);
    const ruta = await id(`INSERT INTO rutas (fecha_programada,vehiculo_externo_id,chofer_externo_id,estado,
      responsable_usuario_id,despachada_en,despachada_por_usuario_id)
      VALUES ($1,'VEH-QA','CHO-QA','DESPACHADA',42,NOW(),42) RETURNING id`, [fechaProgramada]);
    const parada = await id(`INSERT INTO rutas_paradas (ruta_id,secuencia,destino)
      VALUES ($1,1,'Destino') RETURNING id`, [ruta]);
    await ds.query('INSERT INTO rutas_paradas_boletas (parada_id,boleta_id) VALUES ($1,$2)', [parada, boleta]);
    return { solicitud, boleta, ruta, parada, entrega: `/rutas/${ruta}/paradas/${parada}/entrega` };
  }

  async function cerrar() {
    await app.close();
    await new Promise<void>((resolve, reject) => auth.close((e) => e ? reject(e) : resolve()));
    if (authAnterior === undefined) delete process.env.AUTH_SERVICE_URL; else process.env.AUTH_SERVICE_URL = authAnterior;
    await ds.destroy();
    if (!/^abc(457|503|509|516|487|486)_\d+_\d+$/.test(schema)) throw new Error('Esquema de prueba inválido');
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.destroy();
  }
  return { ds, request, sembrar, cerrar, base };
}
