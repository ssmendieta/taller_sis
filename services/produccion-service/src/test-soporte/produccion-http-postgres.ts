import 'reflect-metadata';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../database/data-source';
import { DashboardController } from '../dashboard/dashboard.controller';
import { DashboardService } from '../dashboard/dashboard.service';
import { PermisoProduccionGuard } from '../auth/permiso-produccion.guard';

// Solo QA: migraciones y HTTP reales, Auth controlado, sin tocar cuentas compartidas.
export async function crearEntornoProduccion(clave: '516' | '477' | '428') {
  const opciones = AppDataSource.options as PostgresConnectionOptions;
  if (process.env.RUN_DB_INTEGRATION !== 'true' || !['127.0.0.1', 'localhost', '::1'].includes(opciones.host ?? '')
    || !/^(logistica|produccion|taller)_qa_/.test(String(opciones.database))) {
    throw new Error('Esta prueba requiere una base local temporal de QA.');
  }
  const schema = `abc${clave}_${process.pid}_${Date.now()}`;
  const admin = await new DataSource({ ...opciones, entities: [], migrations: [] }).initialize();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const ds = await new DataSource({ ...opciones, schema, extra: { options: `-c search_path=${schema}` } }).initialize();
  await ds.runMigrations();
  const anterior = process.env.AUTH_SERVICE_URL;
  const auth = createServer((req, res) => {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!['lectura', 'sin-permiso'].includes(token ?? '')) { res.writeHead(401); res.end('{}'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: '42', permisos: token === 'lectura' ? ['ordenes.consultar'] : [] }));
  });
  await new Promise<void>(resolve => auth.listen(0, '127.0.0.1', resolve));
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;
  const modulo = await Test.createTestingModule({ controllers: [DashboardController], providers: [
    DashboardService, PermisoProduccionGuard, { provide: DataSource, useValue: ds },
  ] }).compile();
  const app = modulo.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const request = async (ruta: string, token: string | null = 'lectura') => {
    const res = await fetch(`${base}${ruta}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  const id = async (sql: string, params: unknown[] = []) => String((await ds.query(sql, params))[0].id);
  const receta = await id("INSERT INTO recetas (producto_codigo,producto_nombre) VALUES ('QA','Producto QA') RETURNING id");
  const orden = await id(`INSERT INTO ordenes_produccion (codigo,receta_id,cantidad_solicitada,fecha_programada,responsable_usuario_id)
    VALUES ('QA-1',$1,100,'2026-11-10',42) RETURNING id`, [receta]);
  let numero = 0;
  const material = (unidad = 'kg') => id('INSERT INTO materiales (codigo,nombre,unidad_medida) VALUES ($1,$2,$3) RETURNING id',
    [`QA-${++numero}`, `Material QA ${numero}`, unidad]);
  async function registrar(materialId: string, consumo: number | null, perdida: number | null, unidad = 'kg', fecha = '2026-11-10T12:00:00Z') {
    if (consumo !== null) await ds.query(`INSERT INTO consumos_material (orden_id,material_id,cantidad,unidad,usuario_registro_id,fecha_hora)
      VALUES ($1,$2,$3,$4,42,$5)`, [orden, materialId, consumo, unidad, fecha]);
    if (perdida !== null) await ds.query(`INSERT INTO perdidas_materia_prima (orden_id,material_id,cantidad,unidad,motivo,autor_usuario_id,fecha_hora)
      VALUES ($1,$2,$3,$4,'QA',42,$5)`, [orden, materialId, perdida, unidad, fecha]);
  }
  async function cerrar() {
    await app.close();
    await new Promise<void>((resolve, reject) => auth.close(e => e ? reject(e) : resolve()));
    if (anterior === undefined) delete process.env.AUTH_SERVICE_URL; else process.env.AUTH_SERVICE_URL = anterior;
    await ds.destroy();
    if (!/^abc(516|477|428)_\d+_\d+$/.test(schema)) throw new Error('Esquema temporal inválido');
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.destroy();
  }
  return { ds, request, material, registrar, cerrar, base };
}
