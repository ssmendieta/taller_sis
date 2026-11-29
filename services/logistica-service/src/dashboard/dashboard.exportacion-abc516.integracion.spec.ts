import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';
const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
conPostgres('ABC-516: datos de exportación de Logística con HTTP y PostgreSQL', () => {
  let e: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  beforeAll(async () => {
    e = await crearEntornoLogistica('516');
    const f = await e.sembrar('2026-11-10');
    await e.ds.query("UPDATE solicitudes_salida SET creado_en='2026-11-10T10:00Z' WHERE id=$1", [f.solicitud]);
    await e.ds.query(`UPDATE rutas_paradas SET estado_entrega='ENTREGADA', entregada_en='2026-11-10T22:00Z',
      entrega_actualizada_en='2026-11-10T22:00Z',entrega_usuario_id=42 WHERE id=$1`, [f.parada]);
    await e.ds.query('UPDATE metas_kpi SET meta=NULL, ultimo_color=NULL');
    await e.ds.query("UPDATE metas_kpi SET meta=1 WHERE kpi='TIEMPO_ATENCION'");
  }, 30000);
  afterAll(async () => { await e?.cerrar(); });
  const ruta = '/dashboard/kpis/exportacion/datos';
  it('conserva horas, cero real y null sin calcular otra fórmula', async () => {
    const r = await e.request(ruta + '?desde=2026-11-09&hasta=2026-11-15');
    expect(r.status).toBe(200); expect(r.body.area).toBe('logistica'); expect(r.body.filas).toHaveLength(4);
    expect(r.body.filas.find((f: { kpi: string }) => f.kpi === 'TIEMPO_ATENCION')).toMatchObject({ valor: 12, unidad: 'horas', meta: 1, semaforo: 'ROJO' });
    expect(r.body.filas.find((f: { kpi: string }) => f.kpi === 'INCIDENCIAS_RUTA')).toMatchObject({ valor: 0, unidad: 'por 100', nombre: 'Tasa de incidencias por 100 paradas' });
    expect(r.body.filas.find((f: { kpi: string }) => f.kpi === 'USO_CAPACIDAD')).toMatchObject({ valor: null });
  });
  it('exportar todo el historial no genera avisos rojos ni altera el último color', async () => {
    expect((await e.request(ruta)).status).toBe(200);
    expect((await e.ds.query('SELECT COUNT(*)::int AS n FROM avisos_kpi'))[0].n).toBe(0);
    expect((await e.ds.query("SELECT ultimo_color FROM metas_kpi WHERE kpi='TIEMPO_ATENCION'"))[0].ultimo_color).toBeNull();
  });
  it('exige sesión, permiso y fechas válidas; no acepta formatos de archivo en esta preparación', async () => {
    expect((await e.request(ruta, { token: null })).status).toBe(401);
    expect((await e.request(ruta, { token: 'sin-permiso' })).status).toBe(403);
    for (const query of ['?desde=invalida', '?desde=2026-12-01&hasta=2026-11-01', '?formato=pdf']) expect((await e.request(ruta + query)).status).toBe(400);
  });
});
