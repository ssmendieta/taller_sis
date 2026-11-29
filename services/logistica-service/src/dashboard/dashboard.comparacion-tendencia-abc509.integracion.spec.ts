import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';

const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

conPostgres('ABC-505/509: comparación y tendencia por HTTP con valores de PostgreSQL', () => {
  let entorno: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  beforeAll(async () => {
    entorno = await crearEntornoLogistica('509');
    // Se insertan hechos históricos conocidos; ningún cálculo se sustituye por un stub.
    for (const [fecha, creada, entregada] of [
      ['2026-11-03', '2026-11-03T10:00:00Z', '2026-11-04T10:00:00Z'],
      ['2026-11-10', '2026-11-10T10:00:00Z', '2026-11-10T22:00:00Z'],
    ]) {
      const f = await entorno.sembrar(fecha);
      await entorno.ds.query('UPDATE solicitudes_salida SET creado_en=$2 WHERE id=$1', [f.solicitud, creada]);
      await entorno.ds.query(`UPDATE rutas_paradas SET estado_entrega='ENTREGADA', entregada_en=$2, entrega_actualizada_en=$2,
        entrega_usuario_id=42 WHERE id=$1`, [f.parada, entregada]);
    }
    await entorno.ds.query('UPDATE metas_kpi SET meta=NULL, ultimo_color=NULL');
    await entorno.ds.query("UPDATE metas_kpi SET meta=10 WHERE kpi='TIEMPO_ATENCION'");
  }, 30000);
  afterAll(async () => { await entorno?.cerrar(); });

  it('compara 12 horas actuales contra 24 anteriores y puede mejorar estando en rojo', async () => {
    const res = await entorno.request('/dashboard/kpis?desde=2026-11-09&hasta=2026-11-15', { token: 'lectura' });
    expect(res.status).toBe(200);
    const kpi = res.body.kpis.find((k: { kpi: string }) => k.kpi === 'TIEMPO_ATENCION');
    expect(kpi).toMatchObject({ valor: 12, meta: 10, color: 'ROJO', unidad: 'horas',
      comparacion: { valorAnterior: 24, variacionAbsoluta: -12, variacionPorcentual: -50, tendencia: 'MEJORA',
        periodoAnterior: { desde: '2026-11-02', hasta: '2026-11-08' } } });
  });
  it('la serie tiene semanas consecutivas, valores reales y null en la semana sin entregas', async () => {
    const res = await entorno.request('/dashboard/kpis/TIEMPO_ATENCION/serie-semanal?semanas=3&hasta=2026-11-22');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ kpi: 'TIEMPO_ATENCION', unidad: 'horas', semanas: 3, puntos: [
      { semana: '2026-W45', desde: '2026-11-02', hasta: '2026-11-08', valor: 24 },
      { semana: '2026-W46', desde: '2026-11-09', hasta: '2026-11-15', valor: 12 },
      { semana: '2026-W47', desde: '2026-11-16', hasta: '2026-11-22', valor: null },
    ] });
  });
  it('un cero real de incidencias se distingue de la semana sin denominador', async () => {
    const res = await entorno.request('/dashboard/kpis/INCIDENCIAS_RUTA/serie-semanal?semanas=3&hasta=2026-11-22');
    expect(res.status).toBe(200);
    expect(res.body.puntos.map((p: { valor: number | null }) => p.valor)).toEqual([0, 0, null]);
    expect(res.body.unidad).toBe('por 100'); // No se presenta como el promedio por ruta pendiente de ABC-486.
  });
  it('las consultas filtradas no generan avisos históricos ni cambian el estado del aviso global', async () => {
    await entorno.request('/dashboard/kpis?desde=2026-11-09&hasta=2026-11-15');
    await entorno.request('/dashboard/kpis/TIEMPO_ATENCION/serie-semanal?semanas=3&hasta=2026-11-22');
    expect((await entorno.ds.query('SELECT COUNT(*)::int AS n FROM avisos_kpi'))[0].n).toBe(0);
    expect((await entorno.ds.query("SELECT ultimo_color FROM metas_kpi WHERE kpi='TIEMPO_ATENCION'"))[0].ultimo_color).toBeNull();
  });
  it('exige sesión y permiso, limita semanas y rechaza KPI o parámetros inexistentes', async () => {
    const path = '/dashboard/kpis/TIEMPO_ATENCION/serie-semanal';
    expect((await entorno.request(path, { token: null })).status).toBe(401);
    expect((await entorno.request(path, { token: 'sin-permiso' })).status).toBe(403);
    for (const query of ['semanas=0', 'semanas=53', 'semanas=1.5', 'hasta=no-fecha', 'inventado=1']) {
      expect((await entorno.request(`${path}?${query}`)).status).toBe(400);
    }
    expect((await entorno.request('/dashboard/kpis/NADA/serie-semanal')).status).toBe(404);
  });
});
