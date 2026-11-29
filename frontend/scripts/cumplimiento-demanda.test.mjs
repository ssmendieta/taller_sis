import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { createServer } from 'vite';

let vite, Pagina, Tabla, raiz, responder, llamadas, navegar;
const keys = ['fetch', 'document', 'sessionStorage', 'localStorage', '__usuarioCumplimiento'];
const originales = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
const cumplimiento = (extra = {}) => ({ demandaId: '7', demandaExternaId: 'PED-7', origen: 'VENTAS', estado: 'CONFIRMADA',
  fechaRequerida: '2026-11-30', cantidadPedida: 100, cantidadProducida: 40, porcentajeCumplido: 40, unidades: ['unidad'],
  ordenes: [{ id: 11, codigo: 'OP-11', productoId: 2, estado: 'EN_PRODUCCION', cantidadSolicitada: 100, cantidadProducida: 40, fechaProgramada: '2026-11-30' }], ...extra });

before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' },
    plugins: [{ name: 'sesion-cumplimiento-prueba', enforce: 'pre', transform(_code, id) {
      if (id.replaceAll('\\', '/').endsWith('/context/SesionContext.jsx'))
        return 'export function useSesion(){return {usuario:globalThis.__usuarioCumplimiento};}';
    } }] });
  ({ default: Pagina } = await vite.ssrLoadModule('/src/pages/CumplimientoDemandaPage.jsx'));
  ({ default: Tabla } = await vite.ssrLoadModule('/src/components/produccion/demandas/TablaDemandas.jsx'));
});
beforeEach(() => {
  llamadas = []; responder = () => Response.json(cumplimiento());
  globalThis.document = { title: '' };
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.__usuarioCumplimiento = { permisos: ['ordenes.consultar'] };
  globalThis.fetch = async (url, opciones = {}) => { llamadas.push({ url: new URL(url), opciones }); return responder(url); };
});
afterEach(async () => { if (raiz) await act(async () => raiz.unmount()); raiz = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
function Navegacion() { navegar = useNavigate(); return React.createElement(Routes, null,
  React.createElement(Route, { path: '/demandas/:id/cumplimiento', element: React.createElement(Pagina) })); }
const montar = async () => act(async () => { raiz = Renderer.create(React.createElement(MemoryRouter, { initialEntries: ['/demandas/7/cumplimiento'] }, React.createElement(Navegacion))); });
const textoDe = (n) => typeof n === 'string' ? n : n.children.map(textoDe).join(' ');
const texto = () => textoDe(raiz.root);
const boton = (t) => raiz.root.findAll((n) => n.type === 'button' && textoDe(n).includes(t))[0];

test('ABC-450: consume la demanda indicada con Bearer y muestra cantidades, porcentaje y órdenes', async () => {
  await montar(); assert.equal(llamadas[0].url.pathname, '/api/produccion/demandas/7/cumplimiento');
  assert.equal(llamadas[0].opciones.headers.Authorization, 'Bearer token-prueba');
  assert.match(texto(), /Cumplimiento de PED-7/); assert.match(texto(), /40%/); assert.match(texto(), /30\/11\/2026/);
  assert.ok(raiz.root.findAllByType('a').some((a) => a.props.href === '/ordenes/11'));
});
test('sin órdenes conserva el cero real y muestra un estado vacío claro', async () => {
  responder = () => Response.json(cumplimiento({ cantidadProducida: 0, porcentajeCumplido: 0, ordenes: [] }));
  await montar(); assert.match(texto(), /0%/); assert.match(texto(), /todavía no tiene órdenes/);
});
test('no recalcula ni redondea el porcentaje recibido a un entero', async () => {
  responder = () => Response.json(cumplimiento({ porcentajeCumplido: 33.33 })); await montar();
  assert.match(texto(), /33,33%/); assert.equal(raiz.root.findByType('progress').props.value, 33.33);
});
test('carga, error y reintento funcionan sin mostrar cifras antiguas', async () => {
  let resolver; responder = () => new Promise((r) => { resolver = r; }); await montar();
  assert.match(texto(), /Cargando cumplimiento/);
  await act(async () => resolver(Response.json({ message: 'No disponible' }, { status: 503 })));
  assert.match(texto(), /No disponible/);
  responder = () => Response.json(cumplimiento()); await act(async () => boton('Reintentar').props.onClick());
  assert.match(texto(), /40%/);
});
test('sin permiso no realiza ninguna consulta', async () => {
  globalThis.__usuarioCumplimiento = { permisos: [] }; await montar();
  assert.equal(llamadas.length, 0); assert.match(texto(), /No tienes permiso/);
});
test('informa sesión expirada, restricción y demanda inexistente', async () => {
  for (const [status, patron] of [[401, /Tu sesión expiró/], [403, /No tienes permiso/], [404, /La demanda no existe/]]) {
    responder = () => Response.json({}, { status });
    if (!raiz) await montar(); else await act(async () => boton('Reintentar').props.onClick());
    assert.match(texto(), patron);
  }
});
test('una respuesta de otra demanda no sustituye el resultado actual', async () => {
  const pendientes = []; responder = () => new Promise((r) => pendientes.push(r)); await montar();
  await act(async () => navegar('/demandas/8/cumplimiento'));
  await act(async () => pendientes[1](Response.json(cumplimiento({ demandaId: '8', demandaExternaId: 'PED-8' }))));
  await act(async () => pendientes[0](Response.json(cumplimiento())));
  assert.match(texto(), /Cumplimiento de PED-8/); assert.doesNotMatch(texto(), /Cumplimiento de PED-7/);
});
test('el listado de demandas permite abrir su cumplimiento', async () => {
  await act(async () => { raiz = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(Tabla, {
    demandas: [{ id: '7', demandaExternaId: 'PED-7', origen: 'VENTAS', estado: 'CONFIRMADA', items: [] }],
  }))); });
  assert.equal(raiz.root.find((n) => n.type === 'a' && n.props['aria-label'] === 'Ver cumplimiento de la demanda PED-7').props.href, '/demandas/7/cumplimiento');
});

test('no presenta un total o porcentaje que mezcle kg y unidades', async () => {
  responder = () => Response.json(cumplimiento({ unidades: ['kg', 'unidad'] })); await montar();
  assert.match(texto(), /productos en distintas unidades/);
  assert.doesNotMatch(texto(), /40%/); assert.equal(raiz.root.findAllByType('progress').length, 0);
  assert.match(texto(), /OP-11/);
});
