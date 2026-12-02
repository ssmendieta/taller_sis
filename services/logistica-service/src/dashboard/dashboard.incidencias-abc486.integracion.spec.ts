import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';

// ABC-486: incidencias por ruta despachada con PostgreSQL real por HTTP: promedio por ruta,
// desglose por tipo (todos los tipos, en cero si no hubo) y rutas de peor a mejor.
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

conPostgres('ABC-486: incidencias por ruta con desglose por tipo', () => {
  let e: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  const rutas: Record<string, string> = {};
  const ceros = { RETRASO: 0, AVERIA_VEHICULO: 0, CLIENTE_AUSENTE: 0, DIRECCION_INCORRECTA: 0, CARGA_DANADA: 0, OTRO: 0 };
  const periodo = '?desde=2026-11-09&hasta=2026-11-10';

  const registrar = (ruta: string, tipo: string, n: number) => e.ds.query(`INSERT INTO incidencias_transporte
    (ruta_id,tipo,motivo,registrada_por_usuario_id) SELECT $1,$2,'QA',42 FROM generate_series(1,$3::int)`, [ruta, tipo, n]);

  beforeAll(async () => {
    e = await crearEntornoLogistica('486');
    // A: 1 entrega y 3 incidencias (300 por 100) → la peor.
    rutas.A = (await e.sembrar('2026-11-10')).ruta;
    await registrar(rutas.A, 'RETRASO', 2);
    await registrar(rutas.A, 'CARGA_DANADA', 1);
    // B: 4 entregas y 1 incidencia (25 por 100).
    rutas.B = (await e.sembrar('2026-11-10')).ruta;
    await e.ds.query(`INSERT INTO rutas_paradas (ruta_id,secuencia,destino) SELECT $1,n,'QA' FROM generate_series(2,4) AS n`, [rutas.B]);
    await registrar(rutas.B, 'OTRO', 1);
    // C: despachada sin incidencias → aparece con cero.
    rutas.C = (await e.sembrar('2026-11-09')).ruta;
    // Fuera del periodo y rutas que no salieron: no cuentan.
    await registrar((await e.sembrar('2026-10-01')).ruta, 'RETRASO', 5);
    const [planificada] = await e.ds.query(`INSERT INTO rutas (fecha_programada,vehiculo_externo_id,chofer_externo_id,estado,
      responsable_usuario_id) VALUES ('2026-11-10','V','C','PLANIFICADA',42) RETURNING id`);
    await registrar(planificada.id, 'AVERIA_VEHICULO', 4);
  }, 30000);

  afterAll(async () => { await e?.cerrar(); });

  it('promedio: 4 incidencias en 3 rutas despachadas del periodo', async () => {
    const r = await e.request('/dashboard/metricas' + periodo);
    expect(r.status).toBe(200);
    expect(r.body.incidencias_por_ruta).toEqual({ promedio: 1.33, incidencias: 4, rutas_despachadas: 3, unidad: 'incidencias/ruta' });
  });

  it('CA-05: el detalle ordena las rutas de peor a mejor con su total y tasa por 100 entregas', async () => {
    const r = await e.request('/dashboard/kpis/INCIDENCIAS_RUTA/detalle' + periodo);
    expect(r.status).toBe(200);
    expect(r.body.registros.map((f: any) => [f.id, f.incidencias, f.entregas, f.valor])).toEqual([
      [rutas.A, 3, 1, 300], [rutas.B, 1, 4, 25], [rutas.C, 0, 1, 0],
    ]);
  });

  it('CA-06: desglose por tipo de cada ruta y del periodo; la ruta sin incidencias aparece con cero', async () => {
    const r = await e.request('/dashboard/kpis/INCIDENCIAS_RUTA/detalle' + periodo);
    const porRuta = Object.fromEntries(r.body.registros.map((f: any) => [f.id, f.por_tipo]));
    expect(porRuta[rutas.A]).toEqual({ ...ceros, RETRASO: 2, CARGA_DANADA: 1 });
    expect(porRuta[rutas.B]).toEqual({ ...ceros, OTRO: 1 });
    expect(porRuta[rutas.C]).toEqual(ceros);
    expect(r.body.incidencias_por_tipo).toEqual({ ...ceros, RETRASO: 2, CARGA_DANADA: 1, OTRO: 1 });
  });

  it('ABC-533: métricas y detalle entregan el mismo desglose y tasa sin multiplicar incidencias por parada', async () => {
    const m = await e.request('/dashboard/metricas' + periodo);
    const d = await e.request('/dashboard/kpis/INCIDENCIAS_RUTA/detalle' + periodo);
    expect(m.body.incidencias_por_tipo).toEqual(d.body.incidencias_por_tipo);
    expect(m.body.incidencias_por_tipo).toEqual({ ...ceros, RETRASO: 2, CARGA_DANADA: 1, OTRO: 1 });
    expect(m.body.incidencias_ruta).toMatchObject({ por_100: 66.67, incidencias: 4, entregas: 6 });
    expect(d.body.valor).toBe(m.body.incidencias_ruta.por_100);
    const vacio = await e.request('/dashboard/metricas?desde=2020-01-01&hasta=2020-01-07');
    expect(vacio.body.incidencias_por_tipo).toEqual(ceros);
  });

  it('sin rutas despachadas en el periodo: sin datos y desglose en cero', async () => {
    const m = await e.request('/dashboard/metricas?desde=2020-01-01&hasta=2020-01-07');
    expect(m.body.incidencias_por_ruta).toEqual({ promedio: null, incidencias: 0, rutas_despachadas: 0, unidad: 'incidencias/ruta' });
    const d = await e.request('/dashboard/kpis/INCIDENCIAS_RUTA/detalle?desde=2020-01-01&hasta=2020-01-07');
    expect(d.body).toMatchObject({ registros: [], incidencias_por_tipo: ceros });
  });
});
