import { crearEntornoLogistica } from '../test-soporte/logistica-http-postgres';

const conPostgres = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

conPostgres('ABC-457: hora real y retraso por HTTP con PostgreSQL real', () => {
  let entorno: Awaited<ReturnType<typeof crearEntornoLogistica>>;
  beforeAll(async () => { entorno = await crearEntornoLogistica('457', true); }, 30000);
  afterAll(async () => { await entorno?.cerrar(); });

  it('guarda hora del servidor, autor y observación; el historial conserva la misma hora', async () => {
    const f = await entorno.sembrar();
    const antes = Date.now();
    const res = await entorno.request(f.entrega, { method: 'POST', body: { observacion: 'Recibido por almacén' } });
    expect(res.status).toBe(201);
    const [fila] = await entorno.ds.query('SELECT * FROM rutas_paradas WHERE id=$1', [f.parada]);
    expect(fila.estado_entrega).toBe('ENTREGADA');
    expect(fila.entregada_en.getTime()).toBeGreaterThanOrEqual(antes);
    expect(fila.entregada_en.getTime()).toBeLessThanOrEqual(Date.now());
    expect(fila.entrega_usuario_id).toBe('42');
    expect(fila.entrega_observacion).toBe('Recibido por almacén');
    const historial = await entorno.request(`/historial/rutas/${f.ruta}`, { token: 'lectura' });
    expect(historial.status).toBe(200);
    expect(historial.body.paradas[0].entregadaEn).toBe(fila.entregada_en.toISOString());
    expect(historial.body.paradas[0].entregaUsuarioId).toBe('42');
    expect(historial.body.paradas[0].diferenciaMinutos).toBe(fila.diferencia_minutos);
    const ruta = await entorno.request(`/rutas/${f.ruta}`, { token: 'lectura' });
    expect(ruta.status).toBe(200);
    expect(ruta.body.paradas[0].entregadaEn).toBe(fila.entregada_en.toISOString());
  });

  it('una segunda entrega responde 409 y no modifica la hora real ni el autor', async () => {
    const f = await entorno.sembrar();
    await entorno.request(f.entrega, { method: 'POST', body: {} });
    const leer = async () => (await entorno.ds.query('SELECT entregada_en,entrega_usuario_id FROM rutas_paradas WHERE id=$1', [f.parada]))[0];
    const original = await leer();
    expect((await entorno.request(f.entrega, { method: 'POST', body: { observacion: 'Repetida' } })).status).toBe(409);
    expect(await leer()).toEqual(original);
  });

  it('rechaza horas o autores enviados por el cliente, sin modificar la parada', async () => {
    const f = await entorno.sembrar();
    expect((await entorno.request(f.entrega, { method: 'POST', body: { entregadaEn: '2001-01-01T00:00:00Z', usuarioId: '99' } })).status).toBe(400);
    const [fila] = await entorno.ds.query('SELECT estado_entrega,entregada_en FROM rutas_paradas WHERE id=$1', [f.parada]);
    expect(fila).toEqual({ estado_entrega: 'PENDIENTE', entregada_en: null });
  });

  it('exige motivo al superar el umbral y conserva el dato al reintentar con motivo', async () => {
    const f = await entorno.sembrar('2001-01-01');
    const rechazo = await entorno.request(f.entrega, { method: 'POST', body: {} });
    expect(rechazo.status).toBe(400); expect(rechazo.body.message).toMatch(/motivo del retraso/);
    let [fila] = await entorno.ds.query('SELECT * FROM rutas_paradas WHERE id=$1', [f.parada]);
    expect(fila.entregada_en).toBeNull();
    expect((await entorno.request(f.entrega, { method: 'POST', body: { motivoRetraso: 'Cierre de vía' } })).status).toBe(201);
    [fila] = await entorno.ds.query('SELECT * FROM rutas_paradas WHERE id=$1', [f.parada]);
    expect(fila.diferencia_minutos).toBeGreaterThan(30); expect(fila.motivo_retraso).toBe('Cierre de vía');
    const historial = await entorno.request(`/historial/rutas/${f.ruta}`, { token: 'lectura' });
    expect(historial.body.paradas[0]).toMatchObject({ motivoRetraso: 'Cierre de vía', diferenciaMinutos: fila.diferencia_minutos });
  });

  it('impide entregar sin sesión o sin permiso de gestión', async () => {
    const f = await entorno.sembrar();
    expect((await entorno.request(f.entrega, { method: 'POST', token: null, body: {} })).status).toBe(401);
    expect((await entorno.request(f.entrega, { method: 'POST', token: 'lectura', body: {} })).status).toBe(403);
    expect((await entorno.request(`/historial/rutas/${f.ruta}`, { token: 'sin-permiso' })).status).toBe(403);
  });
});
