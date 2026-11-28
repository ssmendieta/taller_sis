import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';

const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
const KPI = 'TIEMPO_ATENCION';

conPostgres('ABC-503: avisos desde un KPI real por HTTP con PostgreSQL', () => {
  let entorno: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  beforeAll(async () => {
    entorno = await crearEntornoLogistica('503');
    const f = await entorno.sembrar();
    // La solicitud histórica produce un tiempo de atención real superior a la meta.
    expect((await entorno.request(f.entrega, { method: 'POST', body: {} })).status).toBe(201);
  }, 30000);
  beforeEach(async () => {
    await entorno.ds.query('DELETE FROM avisos_kpi');
    await entorno.ds.query('UPDATE metas_kpi SET ultimo_color=NULL');
    await entorno.ds.query('UPDATE metas_kpi SET meta=24 WHERE kpi=$1', [KPI]);
  });
  afterAll(async () => { await entorno?.cerrar(); });

  const calcular = () => entorno.request('/dashboard/kpis', { token: 'lectura' });
  const avisos = () => entorno.request('/dashboard/kpis/avisos', { token: 'lectura' });

  it('un KPI calculado desde solicitudes y entregas crea un aviso con valor, meta, fecha y estado', async () => {
    const res = await calcular(); expect(res.status).toBe(200);
    const kpi = res.body.kpis.find((k: { kpi: string }) => k.kpi === KPI);
    expect(kpi.color).toBe('ROJO'); expect(kpi.valor).toBeGreaterThan(24);
    const lista = await avisos(); expect(lista.status).toBe(200); expect(lista.body).toHaveLength(1);
    expect(lista.body[0]).toMatchObject({ kpi: KPI, valor: kpi.valor, meta: 24, leido: false });
    expect(Number.isNaN(Date.parse(lista.body[0].fecha))).toBe(false);
    expect((await entorno.request('/dashboard/kpis/avisos/sin-leer', { token: 'lectura' })).body.total).toBe(1);
  });

  it('consultas simultáneas del mismo rojo no duplican avisos', async () => {
    const respuestas = await Promise.all(Array.from({ length: 6 }, calcular));
    expect(respuestas.every((r) => r.status === 200)).toBe(true);
    expect((await avisos()).body).toHaveLength(1);
  });

  it('marcar leído es persistente y no avisa otra vez mientras el KPI sigue rojo', async () => {
    await calcular(); const [aviso] = (await avisos()).body;
    const leer = () => entorno.request(`/dashboard/kpis/avisos/${aviso.id}/leido`, { method: 'PATCH', token: 'lectura' });
    expect((await leer()).status).toBe(200); expect((await leer()).status).toBe(200);
    expect((await avisos()).body[0].leido).toBe(true);
    expect((await entorno.request('/dashboard/kpis/avisos/sin-leer', { token: 'lectura' })).body.total).toBe(0);
    await calcular(); expect((await avisos()).body).toHaveLength(1);
  });

  it('solo genera otro aviso después de recuperarse y volver a rojo', async () => {
    await calcular();
    await entorno.ds.query('UPDATE metas_kpi SET meta=9999999 WHERE kpi=$1', [KPI]);
    const recuperado = await calcular();
    expect(recuperado.body.kpis.find((k: { kpi: string }) => k.kpi === KPI).color).toBe('VERDE');
    await entorno.ds.query('UPDATE metas_kpi SET meta=24 WHERE kpi=$1', [KPI]);
    await calcular(); expect((await avisos()).body).toHaveLength(2);
  });

  it('sin meta no crea aviso; exige permisos y el detalle valida KPI inexistente', async () => {
    await entorno.ds.query('UPDATE metas_kpi SET meta=NULL WHERE kpi=$1', [KPI]);
    await calcular(); expect((await avisos()).body).toHaveLength(0);
    expect((await entorno.request('/dashboard/kpis/avisos', { token: null })).status).toBe(401);
    expect((await entorno.request('/dashboard/kpis/avisos', { token: 'sin-permiso' })).status).toBe(403);
    expect((await entorno.request('/dashboard/kpis/INEXISTENTE/detalle', { token: 'lectura' })).status).toBe(404);
  });
});
