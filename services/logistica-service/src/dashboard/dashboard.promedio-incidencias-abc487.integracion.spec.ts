import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
conPostgres('ABC-487: promedio por ruta separado de la tasa por paradas', () => {
  let e: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  let rutaA: string;
  beforeAll(async () => {
    e = await crearEntornoLogistica('487');
    const a = await e.sembrar('2026-11-10'); rutaA = a.ruta;
    const b = await e.sembrar('2026-11-10');
    expect((await e.request(b.entrega, { method: 'POST', body: { motivoRetraso: 'QA' } })).status).toBe(201);
    await e.ds.query("INSERT INTO rutas_paradas (ruta_id,secuencia,destino) VALUES ($1,2,'Otra parada')", [a.ruta]);
    const registrar = (ruta: string, n: number) => e.ds.query(`INSERT INTO incidencias_transporte
      (ruta_id,tipo,motivo,registrada_por_usuario_id) SELECT $1,'RETRASO','QA',42 FROM generate_series(1,$2::int)`, [ruta, n]);
    await registrar(a.ruta, 2); await registrar(b.ruta, 1);
    await e.sembrar('2026-11-11'); // Ruta real con cero incidencias.
    const fuera = await e.sembrar('2026-10-01'); await registrar(fuera.ruta, 9);
    for (const estado of ['PLANIFICADA', 'CANCELADA']) {
      const [r] = await e.ds.query(`INSERT INTO rutas (fecha_programada,vehiculo_externo_id,chofer_externo_id,estado,responsable_usuario_id)
        VALUES ('2026-11-10','V','C',$1,42) RETURNING id`, [estado]);
      await registrar(r.id, 10);
    }
  }, 30000);
  afterAll(async () => { await e?.cerrar(); });
  const query = '?desde=2026-11-09&hasta=2026-11-10';
  it('tres incidencias en dos rutas dan 1,5 por ruta, conservando la tasa 100 por 100 paradas', async () => {
    const r = await e.request('/dashboard/metricas' + query);
    expect(r.status).toBe(200);
    expect(r.body.incidencias_por_ruta).toEqual({ promedio: 1.5, incidencias: 3, rutas_despachadas: 2, unidad: 'incidencias/ruta' });
    expect(r.body.incidencias_ruta).toMatchObject({ por_100: 100, incidencias: 3, entregas: 3, unidad: 'por 100' });
  });
  it('el detalle tiene los mismos conteos y las rutas; incluye completadas y excluye planificadas, canceladas y fuera de fecha', async () => {
    const r = await e.request('/dashboard/kpis/INCIDENCIAS_RUTA/detalle' + query);
    expect(r.status).toBe(200); expect(r.body.registros).toHaveLength(2);
    expect(r.body.incidencias_por_ruta).toMatchObject({ promedio: 1.5, incidencias: 3, rutas_despachadas: 2 });
    expect(r.body.registros.map((f: { incidencias: number }) => f.incidencias).sort()).toEqual([1, 2]);
    expect(r.body.registros.some((f: { estado: string }) => f.estado === 'COMPLETADA')).toBe(true);
  });
  it('una ruta sin incidencias muestra cero; sin rutas muestra null', async () => {
    const cero = await e.request('/dashboard/metricas?desde=2026-11-11&hasta=2026-11-11');
    expect(cero.body.incidencias_por_ruta).toMatchObject({ promedio: 0, rutas_despachadas: 1, incidencias: 0 });
    const vacio = await e.request('/dashboard/metricas?desde=2020-01-01&hasta=2020-01-07');
    expect(vacio.body.incidencias_por_ruta).toMatchObject({ promedio: null, rutas_despachadas: 0, incidencias: 0 });
  });
  it('añadir paradas a la misma ruta no multiplica las incidencias ni cambia el promedio por ruta', async () => {
    await e.ds.query(`INSERT INTO rutas_paradas (ruta_id,secuencia,destino) SELECT $1,n,'QA'
      FROM generate_series(3,6) AS n`, [rutaA]);
    const r = await e.request('/dashboard/metricas' + query);
    expect(r.body.incidencias_por_ruta).toMatchObject({ promedio: 1.5, incidencias: 3, rutas_despachadas: 2 });
    expect(r.body.incidencias_ruta.entregas).toBe(7);
  });
  it('conserva permisos y rechaza un rango invertido', async () => {
    expect((await e.request('/dashboard/metricas', { token: null })).status).toBe(401);
    expect((await e.request('/dashboard/metricas', { token: 'sin-permiso' })).status).toBe(403);
    expect((await e.request('/dashboard/metricas?desde=2026-12-01&hasta=2026-11-01')).status).toBe(400);
  });
  it('una ruta que salió sin paradas también aporta al denominador de rutas', async () => {
    await e.ds.query(`INSERT INTO rutas (fecha_programada,vehiculo_externo_id,chofer_externo_id,estado,
      responsable_usuario_id,despachada_en,despachada_por_usuario_id)
      VALUES ('2026-11-10','V-SIN-PARADAS','C','DESPACHADA',42,NOW(),42)`);
    const r = await e.request('/dashboard/metricas' + query);
    expect(r.body.incidencias_por_ruta).toMatchObject({ promedio: 1, incidencias: 3, rutas_despachadas: 3 });
  });
});
