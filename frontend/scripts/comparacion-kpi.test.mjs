import { before, after, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

let vite, Tarjetas, root, responder, llamadas;
const globals = ['fetch', 'sessionStorage', 'localStorage'];
const originales = globals.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
const periodo = { desde: '2026-11-08', hasta: '2026-11-14' };
const previo = { desde: '2026-11-01', hasta: '2026-11-07' };
const indicador = (extra = {}) => ({ kpi: 'FPY', unidad: '%', valor: 80, meta: 90, color: 'ROJO', sentido: 'MAYOR_ES_MEJOR',
  comparacion: { valorAnterior: 75, variacionAbsoluta: 5, variacionPorcentual: 6.67, tendencia: 'MEJORA', periodoAnterior: previo }, ...extra });
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Tarjetas } = await vite.ssrLoadModule('/src/components/kpis/TarjetasKpi.jsx'));
});
beforeEach(() => {
  llamadas = [];
  responder = () => Response.json({ kpis: [indicador()] });
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, opciones) => { llamadas.push({ url: new URL(url), opciones }); return responder(); };
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
const vista = (props = {}) => React.createElement(MemoryRouter, null, React.createElement(Tarjetas, { area: 'produccion', periodo, ...props }));
const montar = async (props) => act(async () => { root = Renderer.create(vista(props)); });
const texto = () => JSON.stringify(root.toJSON());
const comparacion = (extra) => ({ ...indicador().comparacion, ...extra });
const enlaceDetalle = () => root.root.findAllByType('a').find(a => a.props['aria-label']?.startsWith('Ver detalle'));

test('ABC-505: consulta el periodo con Bearer y conserva meta, semáforo y periodo del detalle', async () => {
  await montar();
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].url.pathname, '/api/produccion/dashboard/kpis');
  assert.deepEqual(Object.fromEntries(llamadas[0].url.searchParams), periodo);
  assert.equal(llamadas[0].opciones.headers.Authorization, 'Bearer token-prueba');
  for (const valor of ['80%', 'Meta: 90%', 'Mejora', '+5 puntos porcentuales', '+6,67%', '01/11/2026 al 07/11/2026']) assert.ok(texto().includes(valor), valor);
  assert.equal(enlaceDetalle().props.href, '/produccion/kpis/FPY?desde=2026-11-08&hasta=2026-11-14');
  assert.ok(texto().includes('ts-badge--ROJO')); // Mejoró frente al anterior, aunque sigue fuera de meta.
});
test('un descenso en horas mejora y una subida en porcentaje puede empeorar: manda el sentido del backend', async () => {
  responder = () => Response.json({ kpis: [indicador({ kpi: 'TIEMPO_CICLO', valor: 10, unidad: 'horas', sentido: 'MENOR_ES_MEJOR',
    comparacion: comparacion({ valorAnterior: 12, variacionAbsoluta: -2, variacionPorcentual: -16.67, tendencia: 'MEJORA' }) }),
    indicador({ kpi: 'MERMA', sentido: 'MENOR_ES_MEJOR', comparacion: comparacion({ tendencia: 'EMPEORA' }) })] });
  await montar();
  assert.ok(texto().includes('-2 horas')); assert.ok(texto().includes('Mejora')); assert.ok(texto().includes('Empeora'));
});
test('anterior cero conserva el cambio absoluto sin inventar cambio relativo ni infinito', async () => {
  responder = () => Response.json({ kpis: [indicador({ comparacion: comparacion({ valorAnterior: 0, variacionAbsoluta: 80, variacionPorcentual: null }) })] });
  await montar(); assert.match(texto(), /\+80 puntos porcentuales/); assert.match(texto(), /valor anterior igual a 0/);
  assert.doesNotMatch(texto(), /Infinity|NaN/);
});
test('cero y sin cambio son datos reales; null se muestra sin comparación', async () => {
  responder = () => Response.json({ kpis: [indicador({ valor: 0, comparacion: comparacion({ valorAnterior: 0, variacionAbsoluta: 0, variacionPorcentual: null, tendencia: 'SIN_CAMBIO' }) }),
    indicador({ kpi: 'MERMA', valor: null, comparacion: comparacion({ valorAnterior: null, variacionAbsoluta: null, variacionPorcentual: null, tendencia: 'SIN_COMPARACION' }) })] });
  await montar(); for (const t of ['0%', 'Sin cambio', 'Sin datos', 'Sin comparación.']) assert.ok(texto().includes(t));
});
test('Logística usa su endpoint, y todo el historial conserva la consulta sin fechas', async () => {
  await montar({ area: 'logistica', periodo: { desde: '', hasta: '' } });
  assert.equal(llamadas[0].url.pathname, '/api/logistica/dashboard/kpis');
  assert.equal(llamadas[0].url.search, ''); assert.match(texto(), /todo el historial/);
});
test('una respuesta anterior no sustituye al periodo nuevo y no quedan cifras antiguas durante la carga', async () => {
  const pendientes = []; responder = () => new Promise(r => pendientes.push(r));
  await montar();
  await act(async () => root.update(vista({ periodo: { desde: '2026-12-01', hasta: '2026-12-07' } })));
  assert.match(texto(), /Cargando KPIs/);
  await act(async () => pendientes[1](Response.json({ kpis: [indicador({ valor: 99 })] })));
  await act(async () => pendientes[0](Response.json({ kpis: [indicador({ valor: 1 })] })));
  assert.match(texto(), /99%/); assert.doesNotMatch(texto(), /\"1%\"/);
});
test('401, 403, respuesta inválida y error temporal muestran mensajes y permiten reintentar', async () => {
  for (const [response, mensaje] of [[Response.json({}, { status: 401 }), /Tu sesión expiró/],
    [Response.json({}, { status: 403 }), /No tienes permiso/], [Response.json({}), /respuesta de KPIs no es válida/],
    [Response.json({ message: 'Temporal' }, { status: 503 }), /Temporal/]]) {
    responder = () => response;
    if (!root) await montar(); else await act(async () => root.root.findByProps({ children: 'Reintentar' }).props.onClick());
    assert.match(texto(), mensaje);
  }
  responder = () => Response.json({ kpis: [indicador()] });
  await act(async () => root.root.findByProps({ children: 'Reintentar' }).props.onClick()); assert.match(texto(), /80%/);
});

test('ABC-528: los atajos envían ambas fechas y Todo vuelve al historial sin comparación', async () => {
  await montar({ periodo: undefined });
  assert.equal(llamadas[0].url.search, ''); assert.match(texto(), /Selecciona desde y hasta/);
  assert.equal(root.root.findAllByProps({ className: 'dash-comparacion' }).length, 0);
  await act(async () => root.root.findByProps({ children: 'Últimos 7 días' }).props.onClick());
  const p = Object.fromEntries(llamadas.at(-1).url.searchParams);
  assert.equal((Date.parse(p.hasta) - Date.parse(p.desde)) / 86400000 + 1, 7);
  assert.equal(root.root.findAllByProps({ className: 'dash-comparacion' }).length, 1);
  await act(async () => root.root.findByProps({ children: 'Todo' }).props.onClick());
  assert.equal(llamadas.at(-1).url.search, ''); assert.match(texto(), /todo el historial/);
});
test('el selector permite ocultar la comparación sin cambiar el valor, la meta ni consultar de nuevo', async () => {
  await montar(); const cantidad = llamadas.length;
  await act(async () => root.root.findByType('select').props.onChange({ target: { value: 'ninguna' } }));
  assert.equal(llamadas.length, cantidad); assert.match(texto(), /80%/); assert.match(texto(), /Meta: 90%/);
  assert.equal(root.root.findAllByProps({ className: 'dash-comparacion' }).length, 0);
});
test('el rango manual rechaza fechas invertidas y aplica un periodo válido al detalle', async () => {
  await montar({ periodo: undefined });
  const cambiar = async (id, value) => act(async () => root.root.findByProps({ id }).props.onChange({ target: { value } }));
  await cambiar('kpis-produccion-desde', '2026-11-15'); await cambiar('kpis-produccion-hasta', '2026-11-10');
  const aplicar = async () => act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  await aplicar(); assert.equal(llamadas.length, 1); assert.match(texto(), /no puede ser posterior/);
  await cambiar('kpis-produccion-hasta', '2026-11-20'); await aplicar();
  assert.deepEqual(Object.fromEntries(llamadas.at(-1).url.searchParams), { desde: '2026-11-15', hasta: '2026-11-20' });
  assert.match(enlaceDetalle().props.href, /desde=2026-11-15&hasta=2026-11-20/);
});
test('las flechas indican subida o bajada; texto y color conservan el sentido del KPI', async () => {
  responder = () => Response.json({ kpis: [indicador({ kpi: 'TIEMPO_CICLO', unidad: 'horas', valor: 10,
    comparacion: comparacion({ valorAnterior: 12, variacionAbsoluta: -2, tendencia: 'MEJORA' }) })] });
  await montar();
  const n = root.root.findByProps({ className: 'dash-variacion dash-variacion--MEJORA' });
  assert.equal(n.findByProps({ 'aria-hidden': 'true' }).children[0], '↓ '); assert.match(texto(), /Mejora/);
});
