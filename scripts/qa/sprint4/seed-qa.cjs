'use strict';
// Synthetic historical fixtures for the LOCAL Taller Sprint 4 demo.
// No accounts, permissions, KPI goals, published events or existing business rows are reset.
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const DAY = 86400000;
const HOUR = 3600000;
const add = (d, days) => new Date(new Date(d).getTime() + days * DAY);
const iso = d => new Date(d).toISOString();
const date = d => iso(d).slice(0, 10);
const at = (d, hours) => new Date(date(d) + 'T00:00:00.000Z').getTime() + hours * HOUR;
const one = async (db, sql, values = []) => (await db.query(sql, values)).rows[0];
const id = async (db, sql, values = []) => String((await one(db, sql, values)).id);
function closedMonday(now = new Date()) {
  const bo = new Date(now.getTime() - 4 * HOUR);
  const d = new Date(date(bo) + 'T12:00:00Z');
  return add(d, -((d.getUTCDay() + 6) % 7) - 7);
}
function assertLocal(env = process.env) {
  if (!['postgres', 'localhost', '127.0.0.1', '::1'].includes(env.DB_HOST || 'localhost'))
    throw Error('Solo se admite PostgreSQL local o el servicio postgres de Compose.');
  if (env.NODE_ENV === 'production') throw Error('Esta carga es solo para el entorno local de QA.');
  for (const [key, value] of Object.entries(env)) {
    if (/PUBSUB.*ENABLED$/.test(key) && /^true$/i.test(value || ''))
      throw Error('Usa docker-compose.sprint3-local.yml: Pub/Sub debe estar desactivado.');
  }
}
async function actors(db) {
  const rows = (await db.query(`SELECT DISTINCT ON (r.nombre) r.nombre, u.id::text AS id
    FROM usuarios u JOIN roles r ON r.id=u.rol_id
    WHERE u.activo AND u.eliminado_en IS NULL AND r.activo
      AND r.nombre IN ('Encargado de Producción','Encargado de Logística','Supervisor')
    ORDER BY r.nombre, (u.correo LIKE '%.qa@taller.test') DESC, u.id`)).rows;
  const out = {};
  for (const r of rows) out[r.nombre.includes('Producción') ? 'produccion' : r.nombre.includes('Logística') ? 'logistica' : 'supervisor'] = r.id;
  const missing = ['produccion', 'logistica'].filter(area => !out[area]);
  if (missing.length) throw Error('Faltan usuarios activos de: ' + missing.join(', ')
    + '. Ejecuta Cargar-Datos-QA.ps1 -CrearUsuariosQa o crealos desde Administracion > Usuarios.');
  return out;
}
async function createQaAccounts(db) {
  const { hash } = require('bcryptjs');
  return transaction(db, 410412418, async () => {
    const created = [];
    const definitions = [
      ['Encargado de Producción', 'produccion.qa@taller.test', 'QA4 - Produccion'],
      ['Encargado de Logística', 'logistica.qa@taller.test', 'QA4 - Logistica'],
      ['Supervisor', 'supervisor.qa@taller.test', 'QA4 - Supervisor'],
    ];
    for (const [role, email, name] of definitions) {
      const r = await one(db, 'SELECT id,activo FROM roles WHERE nombre=$1', [role]);
      if (!r || !r.activo) throw Error('Falta el rol activo ' + role + '. Ejecuta las migraciones de Auth.');
      const existing = await one(db, 'SELECT id,rol_id,activo,eliminado_en FROM usuarios WHERE LOWER(correo)=$1', [email]);
      if (existing) {
        if (!existing.activo || existing.eliminado_en || String(existing.rol_id) !== String(r.id))
          throw Error('La cuenta ' + email + ' ya existe pero esta inactiva o tiene otro rol. Revisala en Usuarios; no se modifico su clave.');
        created.push({ correo: email, rol: role, creada: false });
        continue;
      }
      const password = randomBytes(18).toString('base64url');
      const userId = await id(db, `INSERT INTO usuarios(nombre_completo,correo,password_hash,rol_id,activo)
        VALUES ($1,$2,$3,$4,true) RETURNING id`, [name, email, await hash(password, 10), r.id]);
      await db.query(`INSERT INTO auditoria(usuario_actor_id,accion,entidad,entidad_id,usuario_afectado_id,datos_despues)
        VALUES (NULL,'CREACION_USUARIO','USUARIO',$1::text,$1::bigint,$2::jsonb)`, [userId,
        JSON.stringify({ id: userId, nombre_completo: name, correo: email, rol_id: String(r.id), activo: true, origen: 'seed:qa-sprint4' })]);
      created.push({ correo: email, rol: role, creada: true, password });
    }
    return created;
  });
}
async function transaction(db, lock, action) {
  await db.query('BEGIN');
  try {
    await db.query("SET LOCAL lock_timeout='10s'");
    await db.query('SELECT pg_advisory_xact_lock($1)', [lock]);
    const result = await action();
    await db.query('COMMIT');
    return result;
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
async function production(db, actor, now = new Date()) {
  return transaction(db, 410412419, async () => {
    const prior = await one(db, "SELECT finalizada_en FROM ordenes_produccion WHERE codigo='QA4-W01-A'");
    const anchor = prior ? new Date(date(prior.finalizada_en) + 'T12:00:00Z') : closedMonday(now);
    const material = async (code, name, unit) => {
      await db.query(`INSERT INTO materiales(codigo,nombre,unidad_medida,costo_unitario)
        VALUES ($1,$2,$3,8) ON CONFLICT(codigo) DO NOTHING`, [code, name, unit]);
      const m = await id(db, 'SELECT id FROM materiales WHERE codigo=$1', [code]);
      await db.query(`INSERT INTO inventario_material(material_id,cantidad_disponible)
        VALUES ($1,50000) ON CONFLICT(material_id) DO NOTHING`, [m]);
      return m;
    };
    const flour = await material('QA4-HARINA', 'QA4 - Harina para pruebas', 'kg');
    const oil = await material('QA4-ACEITE', 'QA4 - Aceite sin consumo comparable', 'l');
    const recipe = async (code, unit) => {
      await db.query(`INSERT INTO recetas(producto_codigo,producto_nombre,unidad_producto)
        SELECT $1::varchar,$2::varchar,$3::varchar WHERE NOT EXISTS (SELECT 1 FROM recetas WHERE producto_codigo=$1::varchar AND activa)`,
        [code, 'QA4 - Producto de demostracion ' + code, unit]);
      const r = await id(db, 'SELECT id FROM recetas WHERE producto_codigo=$1 AND activa', [code]);
      await db.query(`INSERT INTO receta_material(receta_id,material_id,cantidad_requerida)
        VALUES ($1,$2,1) ON CONFLICT DO NOTHING`, [r, flour]);
      return r;
    };
    const pan = await recipe('QA4-PAN', 'kg');
    await recipe('QA4-GALLETAS', 'unidad');
    async function demand(code, items, required, received, state = 'CONFIRMADA') {
      let row = await one(db, "SELECT id FROM demandas WHERE origen='VENTAS' AND demanda_externa_id=$1", [code]);
      if (row) return String(row.id);
      const uuid = randomUUID();
      const d = await id(db, `INSERT INTO demandas(origen,demanda_externa_id,fecha_requerida,estado,
        event_id,correlation_id,contenido_hash,recibida_en,confirmada_en,confirmacion_event_id,confirmacion_correlation_id)
        VALUES ('VENTAS',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [code, date(required), state, uuid, randomUUID(), createHash('sha256').update(code).digest('hex'), iso(received),
          state === 'CONFIRMADA' ? iso(received) : null, state === 'CONFIRMADA' ? randomUUID() : null,
          state === 'CONFIRMADA' ? randomUUID() : null]);
      for (const [product, qty, unit] of items) await db.query(
        'INSERT INTO demandas_items(demanda_id,producto_codigo,cantidad,unidad) VALUES ($1,$2,$3,$4)', [d, product, qty, unit]);
      return d;
    }
    const partial = await demand('QA4-PARCIAL-45', [['QA4-PAN', 200, 'kg']], anchor, add(anchor, -2));
    const orders = [];
    for (let w = 0; w < 8; w++) {
      if (w === 4) continue; // A deliberate gap for the weekly chart.
      const day = add(anchor, -w * 7), good = w % 2 === 1;
      for (const label of ['A', 'B']) {
        const code = `QA4-W${String(w + 1).padStart(2, '0')}-${label}`;
        let row = await one(db, 'SELECT id FROM ordenes_produccion WHERE codigo=$1', [code]);
        if (row) { orders.push({ code, id: String(row.id), day: date(day) }); continue; }
        const a = label === 'A';
        const duration = a ? (good ? 1 : 2) : (good ? 3 : 4);
        const finish = new Date(at(day, a ? 14 : (good ? 15 : 16)));
        const start = new Date(finish.getTime() - duration * HOUR);
        const conforming = a ? (good ? 100 : 90) : (good ? 90 : 80);
        const loss = a ? (good ? 2 : 5) : (good ? 4 : 15);
        const required = !a && !good ? add(day, -1) : day;
        const order = await id(db, `INSERT INTO ordenes_produccion(codigo,receta_id,cantidad_solicitada,
          fecha_programada,estado,responsable_usuario_id,iniciada_en,finalizada_en,creado_en,actualizado_en,demanda_id)
          VALUES ($1,$2,100,$3,'FINALIZADA',$4,$5,$6,$7,$6,$8) RETURNING id`,
          [code, pan, date(required), actor, iso(start), iso(finish), iso(new Date(at(day, 8))), w === 0 && a ? partial : null]);
        orders.push({ code, id: order, day: date(day) });
        for (const [before, after, timestamp] of [[null, 'PENDIENTE', new Date(at(day, 8))], ['PENDIENTE', 'PLANIFICADA', new Date(at(day, 10))],
          ['PLANIFICADA', 'EN_PRODUCCION', start], ['EN_PRODUCCION', 'FINALIZADA', finish]]) {
          await db.query(`INSERT INTO historial_estado_orden(orden_id,estado_anterior,estado_nuevo,usuario_responsable_id,fecha_hora,motivo)
            VALUES ($1,$2,$3,$4,$5,'QA4: historial sintetico, no acredita acciones reales')`, [order, before, after, actor, iso(timestamp)]);
        }
        await db.query(`INSERT INTO avances_produccion(orden_id,cantidad_producida,usuario_responsable_id,fecha_hora)
          VALUES ($1,100,$2,$3)`, [order, actor, iso(new Date(finish.getTime() - HOUR / 2))]);
        await db.query(`INSERT INTO resultados_conformes(orden_id,cantidad,responsable_usuario_id,fecha_hora,tipo,causa_defecto)
          VALUES ($1,$2,$3,$4,'CONFORME',NULL)`, [order, conforming, actor, iso(finish)]);
        if (conforming < 100) await db.query(`INSERT INTO resultados_conformes(orden_id,cantidad,responsable_usuario_id,fecha_hora,tipo,causa_defecto)
          VALUES ($1,$2,$3,$4,'DEFECTUOSO','QA4: coccion irregular')`, [order, 100 - conforming, actor, iso(finish)]);
        await db.query(`INSERT INTO consumos_material(orden_id,material_id,cantidad,unidad,usuario_registro_id,fecha_hora)
          VALUES ($1,$2,100,'kg',$3,$4)`, [order, flour, actor, iso(start)]);
        await db.query(`INSERT INTO perdidas_materia_prima(orden_id,material_id,cantidad,unidad,motivo,autor_usuario_id,fecha_hora)
          VALUES ($1,$2,$3,'kg','QA4: perdida sintetica',$4,$5)`, [order, flour, loss, actor, iso(finish)]);
        if (w === 0 && a) await db.query(`INSERT INTO perdidas_materia_prima(orden_id,material_id,cantidad,unidad,motivo,autor_usuario_id,fecha_hora)
          VALUES ($1,$2,2,'l','QA4: sin consumo comparable; debe excluirse',$3,$4)`, [order, oil, actor, iso(finish)]);
        await db.query(`INSERT INTO lotes(codigo,orden_id,cantidad,responsable_usuario_id,fecha_hora)
          VALUES ($1,$2,$3,$4,$5)`, ['L-' + code, order, conforming, actor, iso(new Date(finish.getTime() + 5 * 60000))]);
      }
    }
    const baseNow = new Date(date(new Date(now.getTime() - 4 * HOUR)) + 'T12:00:00Z');
    await demand('QA4-CREAR-ORDEN', [['QA4-PAN', 100, 'kg']], add(baseNow, 7), baseNow);
    await demand('QA4-MULTIPRODUCTO', [['QA4-PAN', 100, 'kg'], ['QA4-GALLETAS', 50, 'unidad']], add(baseNow, 7), baseNow);
    await demand('QA4-RECIBIDA-NO-PLANIFICABLE', [['QA4-PAN', 10, 'kg']], add(baseNow, 7), baseNow, 'RECIBIDA');
    const activeDemand = await demand('QA4-FINALIZAR-Y-AVISAR', [['QA4-PAN', 100, 'kg']], add(baseNow, 2), baseNow);
    if (!await one(db, "SELECT id FROM ordenes_produccion WHERE codigo='QA4-ACTIVA'")) {
      const o = await id(db, `INSERT INTO ordenes_produccion(codigo,receta_id,cantidad_solicitada,fecha_programada,
        estado,responsable_usuario_id,iniciada_en,demanda_id,creado_en)
        VALUES ('QA4-ACTIVA',$1,100,$2,'EN_PRODUCCION',$3,$4,$5,$4) RETURNING id`,
        [pan, date(add(baseNow, 2)), actor, iso(add(baseNow, -1)), activeDemand]);
      await db.query(`INSERT INTO historial_estado_orden(orden_id,estado_anterior,estado_nuevo,usuario_responsable_id,motivo)
        VALUES ($1,NULL,'EN_PRODUCCION',$2,'QA4: escenario sintetico para completar desde pantalla')`, [o, actor]);
      await db.query(`INSERT INTO avances_produccion(orden_id,cantidad_producida,usuario_responsable_id) VALUES ($1,100,$2)`, [o, actor]);
      await db.query(`INSERT INTO consumos_material(orden_id,material_id,cantidad,unidad,usuario_registro_id)
        VALUES ($1,$2,100,'kg',$3)`, [o, flour, actor]);
    }
    return { area: 'produccion', anchor: date(anchor), until: date(add(anchor, 6)), actor, orders,
      partialDemand: partial, product: 'QA4-PAN', prefix: 'QA4-' };
  });
}
const vehicles = [1, 2, 3].map(n => ({ idExterno: `QA4-VEH-${n}`, placa: `QA4-00${n}`,
  descripcion: 'QA4 - Vehiculo sintetico', capacidad: { valor: '100.0000', unidad: 'kg' }, disponible: true }));
const drivers = [1, 2, 3].map(n => ({ idExterno: `QA4-CHO-${n}`, nombre: `QA4 - Chofer de prueba ${n}`,
  licenciaCategoria: 'C', disponible: true }));
async function logistics(db, actor, manifest, now = new Date()) {
  if (!Array.isArray(manifest.orders) || !manifest.orders.length) throw Error('Falta el resultado de la carga de Produccion.');
  return transaction(db, 414415430, async () => {
    async function resources(day) {
      const d = date(day);
      let s = await one(db, 'SELECT id,datos FROM recursos_externos_snapshots WHERE fecha=$1 FOR UPDATE', [d]);
      if (!s) {
        const payload = { version: 'recursos-logisticos.v1', fecha: d, generadoEn: iso(now), vehiculos: vehicles, choferes: drivers };
        s = await one(db, `INSERT INTO recursos_externos_snapshots(fecha,version,generado_en,sincronizado_en,datos)
          VALUES ($1,'recursos-logisticos.v1',$2,$2,$3) RETURNING id,datos`, [d, iso(now), JSON.stringify(payload)]);
      } else {
        const p = s.datos;
        if (!p || !Array.isArray(p.vehiculos) || !Array.isArray(p.choferes))
          throw Error('La copia de recursos para ' + d + ' no es valida; no se modifica.');
        let changed = false;
        for (const [key, values] of [['vehiculos', vehicles], ['choferes', drivers]]) {
          for (const v of values) if (!p[key].some(x => x.idExterno === v.idExterno)) { p[key].push(v); changed = true; }
        }
        if (changed) await db.query('UPDATE recursos_externos_snapshots SET datos=$2 WHERE id=$1', [s.id, JSON.stringify(p)]);
      }
      for (const v of vehicles) await db.query(`INSERT INTO recursos_externos_vehiculos(snapshot_id,fecha,id_externo,placa,
        descripcion,capacidad_valor,capacidad_unidad,disponible) VALUES ($1,$2,$3,$4,$5,100,'kg',true)
        ON CONFLICT(snapshot_id,id_externo) DO NOTHING`, [s.id, d, v.idExterno, v.placa, v.descripcion]);
      for (const c of drivers) await db.query(`INSERT INTO recursos_externos_choferes(snapshot_id,fecha,id_externo,nombre,licencia_categoria,disponible)
        VALUES ($1,$2,$3,$4,'C',true) ON CONFLICT(snapshot_id,id_externo) DO NOTHING`, [s.id, d, c.idExterno, c.nombre]);
    }
    const routes = [];
    async function route(key, day, vehicleNumber, order, good, pending = false) {
      const marker = 'QA4: ' + key;
      const existing = await one(db, 'SELECT id FROM rutas WHERE despacho_observacion=$1', [marker]);
      if (existing) { routes.push({ key, id: String(existing.id) }); return; }
      await resources(day);
      const dispatch = new Date(at(day, 17));
      const finish = pending ? null : new Date(at(day, !good && vehicleNumber === 2 ? 43 : 19));
      const r = await id(db, `INSERT INTO rutas(fecha_programada,vehiculo_externo_id,chofer_externo_id,estado,
        responsable_usuario_id,despachada_en,despachada_por_usuario_id,completada_en,despacho_observacion,creado_en)
        VALUES ($1,$2,$3,$4,$5,$6,$5,$7,$8,$9) RETURNING id`, [date(day), `QA4-VEH-${vehicleNumber}`, `QA4-CHO-${vehicleNumber}`,
          pending ? 'DESPACHADA' : 'COMPLETADA', actor, iso(dispatch), finish && iso(finish), marker, iso(add(day, -1))]);
      routes.push({ key, id: r });
      const count = pending ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const quantity = pending ? 20 : (!good && vehicleNumber === 2 ? 20 : 40);
        const delivered = pending ? null : new Date(at(day, i === 0 ? 18 : (!good && vehicleNumber === 2 ? 43 : 19)));
        const requested = new Date(at(day, 12 + i));
        const s = await id(db, `INSERT INTO solicitudes_salida(orden_id,destino_documental,motivo,responsable_usuario_id,estado,creado_en,actualizado_en)
          VALUES ($1,$2,'QA4: solicitud sintetica',$3,'PREPARADA',$4,$4) RETURNING id`,
          [order.id, `QA4 - Destino ${key}-${i + 1}`, actor, iso(requested)]);
        const reference = 'L-' + order.code;
        await db.query('INSERT INTO solicitudes_salida_items(solicitud_id,referencia,cantidad) VALUES ($1,$2,$3)', [s, reference, quantity]);
        const b = await id(db, `INSERT INTO boletas_envio(solicitud_salida_id,estado,responsable_usuario_id,producto_codigo,unidad,creado_en,actualizado_en)
          VALUES ($1,'EMITIDA',$2,'QA4-PAN','kg',$3,$3) RETURNING id`, [s, actor, iso(new Date(at(day, 16.5)))]);
        await db.query('INSERT INTO boletas_envio_items(boleta_id,referencia,cantidad) VALUES ($1,$2,$3)', [b, reference, quantity]);
        await db.query(`INSERT INTO boletas_envio_historial(boleta_id,estado_anterior,estado_nuevo,usuario_actor_id,motivo,fecha_hora)
          VALUES ($1,'BORRADOR','EMITIDA',$2,'QA4: emision historica sintetica',$3)`, [b, actor, iso(new Date(at(day, 16.5)))]);
        const difference = delivered ? Math.round((delivered.getTime() - at(add(day, 1), 4)) / 60000) : null;
        const p = await id(db, `INSERT INTO rutas_paradas(ruta_id,secuencia,destino,estado_entrega,entrega_actualizada_en,
          entrega_usuario_id,entregada_en,diferencia_minutos,motivo_retraso,entrega_observacion)
          VALUES ($1,$2,$3,$4,$5,$6,$5,$7,$8,$9) RETURNING id`, [r, i + 1, `QA4 - Destino ${key}-${i + 1}`,
          pending ? 'PENDIENTE' : 'ENTREGADA', delivered && iso(delivered), delivered ? actor : null, difference,
          difference > 0 ? 'QA4: trafico de prueba' : null, delivered ? 'QA4: entrega sintetica' : null]);
        await db.query('INSERT INTO rutas_paradas_boletas(parada_id,boleta_id) VALUES ($1,$2)', [p, b]);
      }
      const types = pending ? [] : good ? (vehicleNumber === 1 ? ['RETRASO'] : [])
        : vehicleNumber === 1 ? ['RETRASO'] : ['CLIENTE_AUSENTE', 'AVERIA_VEHICULO'];
      for (const type of types) await db.query(`INSERT INTO incidencias_transporte(ruta_id,tipo,motivo,registrada_por_usuario_id,registrada_en)
        VALUES ($1,$2,'QA4: incidencia sintetica',$3,$4)`, [r, type, actor, iso(dispatch)]);
    }
    for (const o of manifest.orders) {
      const match = /^QA4-W(\d+)-([AB])$/.exec(o.code);
      if (!match) throw Error('Orden QA inesperada.');
      const w = Number(match[1]) - 1;
      await route(o.code, new Date(o.day + 'T12:00:00Z'), match[2] === 'A' ? 1 : 2, o, w % 2 === 1);
    }
    const today = new Date(date(new Date(now.getTime() - 4 * HOUR)) + 'T12:00:00Z');
    await route('PENDIENTE-EN-RIESGO', add(today, -1), 3, manifest.orders[1], false, true);
    for (let d = 0; d <= 7; d++) await resources(add(today, d));
    return { area: 'logistica', anchor: manifest.anchor, until: manifest.until, routes,
      riskRoute: routes.find(r => r.key === 'PENDIENTE-EN-RIESGO').id, actor, prefix: 'QA4-' };
  });
}
async function main() {
  const args = process.argv.slice(2);
  const option = name => args.find(s => s.startsWith('--' + name + '='))?.split('=').slice(1).join('=');
  if (!args.includes('--local-qa')) throw Error('Falta --local-qa. No se ejecuta ninguna carga.');
  assertLocal();
  const area = option('area');
  if (!['auth', 'produccion', 'logistica'].includes(area)) throw Error('Area invalida.');
  const { Client } = require('pg');
  const db = new Client({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_DATABASE, connectionTimeoutMillis: 10000 });
  if (!process.env.DB_DATABASE) throw Error('DB_DATABASE debe venir del servicio local.');
  await db.connect();
  try {
    const actor = option('actor');
    if (area !== 'auth' && !/^[1-9]\d*$/.test(actor || '')) throw Error('Falta un usuario real del area.');
    const accounts = area === 'auth' && args.includes('--crear-usuarios') ? await createQaAccounts(db) : null;
    const result = area === 'auth' ? await actors(db) : area === 'produccion' ? await production(db, actor)
      : await logistics(db, actor, JSON.parse(Buffer.from(option('manifest') || '', 'base64').toString('utf8')));
    if (accounts) result.cuentas = accounts;
    if (area !== 'auth') {
      // Use the application's compiled KPI calculations, including any existing local rows.
      // This is read-only: false suppresses KPI notification generation here.
      const { DashboardService } = require(require('node:path').join(process.cwd(), 'dist/dashboard/dashboard.service.js'));
      const dashboard = new DashboardService({ query: async (sql, values) => (await db.query(sql, values)).rows });
      const live = await dashboard.obtenerKpisConSemaforo({ desde: result.anchor, hasta: result.until }, false);
      result.indicadores = live.kpis.map(k => ({ kpi: k.kpi, valor: k.valor, unidad: k.unidad }));
      if (result.indicadores.some(k => k.valor === null || k.valor === undefined))
        throw Error('Los datos se guardaron, pero un KPI sigue sin valor. Revisa la version compilada del servicio.');
    }
    console.log('QA_RESULT=' + JSON.stringify(result));
  } finally { await db.end(); }
}
module.exports = { production, logistics, actors, createQaAccounts, assertLocal, closedMonday };
if (require.main === module || process.argv[1] === '-') main().catch(e => { console.error('QA_ERROR: ' + e.message); process.exitCode = 1; });
