import { crearEntornoProduccion } from '../test-soporte/produccion-http-postgres';
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
conPostgres('ABC-477: verificación de merma por HTTP y PostgreSQL', () => {
  let e: Awaited<ReturnType<typeof crearEntornoProduccion>>;
  beforeAll(async () => { e = await crearEntornoProduccion('477'); }, 30000);
  beforeEach(async () => {
    await e.ds.query('DELETE FROM consumos_material');
    await e.ds.query('DELETE FROM perdidas_materia_prima');
    await e.ds.query('DELETE FROM avisos_kpi');
    await e.ds.query('UPDATE metas_kpi SET meta=NULL, ultimo_color=NULL');
    await e.ds.query("UPDATE metas_kpi SET meta=4 WHERE kpi='MERMA'");
  });
  afterAll(async () => { await e?.cerrar(); });
  const metricas = (q = '') => e.request('/dashboard/metricas' + q);
  const indicador = async (q = '') => (await e.request('/dashboard/kpis' + q)).body.kpis.find((k: { kpi: string }) => k.kpi === 'MERMA');

  it('5 kg perdidos sobre 100 consumidos producen 5% en métricas y tarjeta, con menor como mejor', async () => {
    const m = await e.material(); await e.registrar(m, 100, 5);
    const r = await metricas(); expect(r.status).toBe(200);
    expect(r.body.merma).toMatchObject({ porcentaje: 5, materiales_con_consumo: 1, materiales_sin_consumo: 0 });
    expect(r.body.merma.por_material[0]).toMatchObject({ perdida: 5, consumo: 100, porcentaje: 5, unidad: 'kg' });
    expect(await indicador()).toMatchObject({ valor: 5, unidad: '%', meta: 4, color: 'ROJO', sentido: 'MENOR_ES_MEJOR' });
    const detalle = await e.request('/dashboard/kpis/MERMA/detalle');
    expect(detalle.status).toBe(200);
    expect(detalle.body).toMatchObject({ disponible: true, valor: r.body.merma.porcentaje, unidad: '%' });
    expect(detalle.body.registros[0]).toMatchObject({ perdida: 5, consumo: 100, valor: 5, unidad: 'kg' });
  });
  it('consumo sin pérdidas da cero real; sin consumo da null y nunca se divide por cero', async () => {
    const m = await e.material(); await e.registrar(m, 100, null);
    expect((await metricas()).body.merma.porcentaje).toBe(0);
    expect(await indicador()).toMatchObject({ valor: 0, color: 'VERDE' });
    await e.ds.query('DELETE FROM consumos_material');
    expect((await metricas()).body.merma.porcentaje).toBeNull();
    expect(await indicador()).toMatchObject({ valor: null, color: null });
    await e.registrar(m, null, 5);
    const r = await metricas();
    expect(r.body.merma).toMatchObject({ porcentaje: null, materiales_sin_consumo: 1 });
    expect(r.body.merma.por_material[0]).toMatchObject({ porcentaje: null, motivo: 'SIN_CONSUMO' });
    const detalle = await e.request('/dashboard/kpis/MERMA/detalle');
    expect(detalle.body).toMatchObject({ disponible: true, valor: null });
    expect(detalle.body.registros[0]).toMatchObject({ perdida: 5, consumo: 0, valor: null, motivo: 'SIN_CONSUMO' });
  });
  it('convierte gramos a kg antes de comparar pérdida con consumo del mismo material', async () => {
    const m = await e.material(); await e.registrar(m, 100, null, 'kg'); await e.registrar(m, null, 5000, 'g');
    const r = await metricas(); expect(r.body.merma.porcentaje).toBe(5);
    expect(r.body.merma.por_material).toHaveLength(1);
    expect(r.body.merma.por_material[0]).toMatchObject({ perdida: 5, consumo: 100, unidad: 'kg' });
  });
  it('no convierte litros en kg: conserva la pérdida incompatible como SIN_CONSUMO', async () => {
    const m = await e.material(); await e.registrar(m, 100, null, 'kg'); await e.registrar(m, null, 10, 'l');
    const r = await metricas();
    expect(r.body.merma).toMatchObject({ porcentaje: 0, materiales_con_consumo: 1, materiales_sin_consumo: 1 });
    expect(r.body.merma.por_material.find((f: { unidad: string }) => f.unidad === 'l')).toMatchObject({ perdida: 10, consumo: 0, porcentaje: null, motivo: 'SIN_CONSUMO' });
  });
  it('con magnitudes distintas verifica la agregación vigente por magnitud, sin sumar kg y litros', async () => {
    const masa = await e.material('kg'); const volumen = await e.material('l');
    await e.registrar(masa, 100, 10, 'kg'); await e.registrar(volumen, 50, 10, 'l');
    const r = await metricas();
    expect(r.body.merma.por_material.map((f: { porcentaje: number }) => f.porcentaje).sort((a: number, b: number) => a - b)).toEqual([10, 20]);
    expect(r.body.merma.porcentaje).toBe(15); // Regla implementada en ABC-474/476: promedio de porcentajes por magnitud.
  });
  it('filtra por fecha de consumo/pérdida y conserva el mismo valor en comparación y serie semanal', async () => {
    const m = await e.material(); await e.registrar(m, 100, 5);
    await e.registrar(m, 100, 20, 'kg', '2026-11-03T12:00:00Z');
    const q = '?desde=2026-11-09&hasta=2026-11-15';
    expect((await metricas(q)).body.merma.porcentaje).toBe(5);
    const detalle = await e.request('/dashboard/kpis/MERMA/detalle' + q);
    expect(detalle.body).toMatchObject({ disponible: true, valor: 5, periodo: { desde: '2026-11-09', hasta: '2026-11-15' } });
    expect(detalle.body.registros).toHaveLength(1);
    expect(await indicador(q)).toMatchObject({ valor: 5, comparacion: { valorAnterior: 20, variacionAbsoluta: -15, variacionPorcentual: -75, tendencia: 'MEJORA' } });
    const serie = await e.request('/dashboard/kpis/MERMA/serie-semanal?semanas=3&hasta=2026-11-22');
    expect(serie.status).toBe(200); expect(serie.body.puntos.map((p: { valor: number | null }) => p.valor)).toEqual([20, 5, null]);
    expect((await metricas('?hasta=2026-11-08')).body.merma.porcentaje).toBe(20);
    expect((await metricas('?desde=2026-11-09')).body.merma.porcentaje).toBe(5);
  });
  it('protege métricas, tarjeta y serie con sesión y permiso y rechaza fechas inválidas', async () => {
    for (const path of ['/dashboard/metricas', '/dashboard/kpis', '/dashboard/kpis/MERMA/serie-semanal', '/dashboard/kpis/MERMA/detalle']) {
      expect((await e.request(path, null)).status).toBe(401);
      expect((await e.request(path, 'sin-permiso')).status).toBe(403);
    }
    expect((await metricas('?desde=incorrecta')).status).toBe(400);
    expect((await metricas('?desde=2026-12-01&hasta=2026-11-01')).status).toBe(400);
  });
});
