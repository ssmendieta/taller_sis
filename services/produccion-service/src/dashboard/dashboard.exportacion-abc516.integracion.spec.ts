import { crearEntornoProduccion } from '../test-soporte/produccion-http-postgres';
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
conPostgres('ABC-516: datos de exportación de Producción con HTTP y PostgreSQL', () => {
  let e: Awaited<ReturnType<typeof crearEntornoProduccion>>;
  beforeAll(async () => {
    e = await crearEntornoProduccion('516');
    const m = await e.material();
    await e.registrar(m, 100, 5);
    await e.registrar(m, 80, 8, 'kg', '2026-11-03T12:00:00Z');
    await e.ds.query('UPDATE metas_kpi SET meta=NULL, ultimo_color=NULL');
    await e.ds.query("UPDATE metas_kpi SET meta=4 WHERE kpi='MERMA'");
  }, 30000);
  afterAll(async () => { await e?.cerrar(); });
  const ruta = '/dashboard/kpis/exportacion/datos';
  const periodo = '?desde=2026-11-09&hasta=2026-11-15';
  it('devuelve cuatro filas numéricas y la comparación del mismo periodo que el tablero', async () => {
    const r = await e.request(ruta + periodo);
    expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toMatchObject({ version: 1, area: 'produccion', periodo: { desde: '2026-11-09', hasta: '2026-11-15' } });
    expect(r.body.filas).toHaveLength(4); expect(Number.isNaN(Date.parse(r.body.generadoEn))).toBe(false);
    expect(r.body.filas.find((f: { kpi: string }) => f.kpi === 'MERMA')).toMatchObject({
      valor: 5, meta: 4, unidad: '%', semaforo: 'ROJO', valorAnterior: 10,
      variacionAbsoluta: -5, unidadVariacionAbsoluta: 'puntos porcentuales', variacionPorcentual: -50, tendencia: 'MEJORA',
      periodoAnterior: { desde: '2026-11-02', hasta: '2026-11-08' },
    });
    const normal = await e.request('/dashboard/kpis' + periodo);
    for (const k of normal.body.kpis) {
      const f = r.body.filas.find((fila: { kpi: string }) => fila.kpi === k.kpi);
      expect([f.valor, f.meta, f.semaforo, f.unidad]).toEqual([k.valor, k.meta, k.color, k.unidad]);
    }
  });
  it('sin datos conserva null y sin periodo no fabrica comparaciones ni genera avisos', async () => {
    const r = await e.request(ruta);
    expect(r.status).toBe(200); expect(r.body.periodo).toEqual({ desde: null, hasta: null });
    const fpy = r.body.filas.find((f: { kpi: string }) => f.kpi === 'FPY');
    expect(fpy).toMatchObject({ valor: null, meta: null, semaforo: null, valorAnterior: null, variacionPorcentual: null, tendencia: 'SIN_COMPARACION' });
    expect((await e.ds.query('SELECT COUNT(*)::int AS n FROM avisos_kpi'))[0].n).toBe(0);
    expect((await e.ds.query("SELECT ultimo_color FROM metas_kpi WHERE kpi='MERMA'"))[0].ultimo_color).toBeNull();
  });
  it('rango vacío, abierto, invertido, parámetros extra y permisos conservan las reglas del dashboard', async () => {
    const vacio = await e.request(ruta + '?desde=2020-01-01&hasta=2020-01-07');
    expect(vacio.body.filas.every((f: { valor: number | null }) => f.valor === null)).toBe(true);
    const abierto = await e.request(ruta + '?hasta=2026-11-15');
    expect(abierto.body.filas.every((f: { tendencia: string }) => f.tendencia === 'SIN_COMPARACION')).toBe(true);
    expect((await e.request(ruta, null)).status).toBe(401);
    expect((await e.request(ruta, 'sin-permiso')).status).toBe(403);
    for (const query of ['?desde=2026-12-01&hasta=2026-11-01', '?desde=incorrecta', '?formato=pdf']) expect((await e.request(ruta + query)).status).toBe(400);
  });
});
