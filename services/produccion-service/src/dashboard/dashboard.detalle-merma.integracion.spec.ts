// ABC-428: el detalle de MERMA por HTTP y PostgreSQL coincide con el KPI del tablero y del semáforo.
import { crearEntornoProduccion } from '../test-soporte/produccion-http-postgres';
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
conPostgres('ABC-428: detalle de merma por HTTP y PostgreSQL', () => {
  let e: Awaited<ReturnType<typeof crearEntornoProduccion>>;
  beforeAll(async () => { e = await crearEntornoProduccion('428'); }, 30000);
  beforeEach(async () => {
    await e.ds.query('DELETE FROM consumos_material');
    await e.ds.query('DELETE FROM perdidas_materia_prima');
  });
  afterAll(async () => { await e?.cerrar(); });
  const detalle = (q = '') => e.request('/dashboard/kpis/MERMA/detalle' + q);
  const indicador = async (q = '') => (await e.request('/dashboard/kpis' + q)).body.kpis.find((k: { kpi: string }) => k.kpi === 'MERMA');

  it('muestra cada material con su pérdida, consumo y merma; el total es el mismo valor del KPI', async () => {
    const harina = await e.material(); const azucar = await e.material(); const aceite = await e.material('l');
    await e.registrar(harina, 100, 5);
    await e.registrar(azucar, 20, null); await e.registrar(azucar, null, 3000, 'g');
    await e.registrar(aceite, null, 2, 'l');
    const r = await detalle();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kpi: 'MERMA', disponible: true, unidad: '%', valor: 6.67 });
    expect(r.body.valor).toBe((await indicador()).valor);
    expect(r.body.valor).toBe((await e.request('/dashboard/metricas')).body.merma.porcentaje);
    expect(r.body.registros.map((x: { valor: number | null; perdida: number; consumo: number; unidad: string; motivo: string | null }) =>
      [x.valor, x.perdida, x.consumo, x.unidad, x.motivo])).toEqual([
      [15, 3, 20, 'kg', null],
      [5, 5, 100, 'kg', null],
      [null, 2, 0, 'l', 'SIN_CONSUMO'],
    ]);
  });

  it('respeta el periodo igual que el KPI y sin datos devuelve valor null sin filas', async () => {
    const m = await e.material();
    await e.registrar(m, 100, 5);
    await e.registrar(m, 100, 20, 'kg', '2026-11-03T12:00:00Z');
    const q = '?desde=2026-11-09&hasta=2026-11-15';
    const r = await detalle(q);
    expect(r.body).toMatchObject({ valor: 5, periodo: { desde: '2026-11-09', hasta: '2026-11-15' } });
    expect(r.body.valor).toBe((await indicador(q)).valor);
    expect((await detalle('?desde=2026-12-01&hasta=2026-12-07')).body).toMatchObject({ valor: null, registros: [] });
  });
});
