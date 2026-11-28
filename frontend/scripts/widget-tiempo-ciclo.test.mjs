import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const claves = ['document', 'sessionStorage', 'localStorage', 'fetch'];
const originales = claves.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
let vite, Widget, Pagina, raiz, llamadas, responder;
const metrica = (promedio_horas = 5.25, ordenes_evaluadas = 4) => ({ tiempo_ciclo: { promedio_horas, ordenes_evaluadas, unidad: 'horas' },
  cumplimiento_fecha: { porcentaje: 80, a_tiempo: 8, total_finalizadas: 10, unidad: '%' },
  calidad: { fpy: null, total_evaluado: 0, unidades_conformes_primera: 0, unidades_recuperadas: 0, porcentaje_conformes: 0 } });

before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Widget } = await vite.ssrLoadModule('/src/components/produccion/WidgetTiempoCiclo.jsx'));
  ({ default: Pagina } = await vite.ssrLoadModule('/src/pages/DashboardProduccionPage.jsx'));
});
beforeEach(() => {
  llamadas = [];
  responder = () => Response.json(metrica());
  globalThis.document = { title: '' };
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    if (!u.pathname.endsWith('/dashboard/metricas')) return Response.json({ kpis: [] });
    llamadas.push({ u, opciones });
    return responder(u);
  };
});
afterEach(async () => { if (raiz) await act(async () => raiz.unmount()); raiz = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
const textoDe = (n) => typeof n === 'string' ? n : n.children.map(textoDe).join(' ');
const texto = () => textoDe(raiz.root).replace(/\s+/g, ' ');
const total = () => raiz.root.findAllByProps({ className: 'dash-grafico-total' }).map(textoDe)[0];
const boton = (t) => raiz.root.findAll((n) => n.type === 'button' && textoDe(n).includes(t))[0];
const montar = async (C = Widget) => act(async () => { raiz = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(C))); });
async function periodo(desde, hasta) {
  await act(async () => raiz.root.findByProps({ id: 'tiempo-ciclo-desde' }).props.onChange({ target: { value: desde } }));
  await act(async () => raiz.root.findByProps({ id: 'tiempo-ciclo-hasta' }).props.onChange({ target: { value: hasta } }));
  await act(async () => raiz.root.findByType('form').props.onSubmit({ preventDefault() {} }));
}

test('ABC-467: muestra horas y cantidad del backend con Bearer', async () => {
  await montar();
  assert.equal(total(), '5,25 horas');
  assert.match(texto(), /4 órdenes finalizadas/);
  assert.equal(llamadas[0].opciones.headers.Authorization, 'Bearer token-prueba');
  assert.ok(llamadas[0].u.searchParams.get('desde'));
});
test('conserva el periodo en la consulta y en el enlace al detalle', async () => {
  await montar(); await periodo('2026-11-01', '2026-11-10');
  assert.equal(llamadas.at(-1).u.search, '?desde=2026-11-01&hasta=2026-11-10');
  assert.equal(raiz.root.findByType('a').props.href, '/produccion/kpis/TIEMPO_CICLO?desde=2026-11-01&hasta=2026-11-10');
  await act(async () => boton('Todo').props.onClick());
  assert.equal(llamadas.at(-1).u.search, '');
});
test('null muestra sin datos y cero horas sigue siendo un valor válido', async () => {
  responder = () => Response.json(metrica(null, 0)); await montar();
  assert.equal(total(), 'Sin datos'); assert.match(texto(), /Sin órdenes finalizadas/);
  responder = () => Response.json(metrica(0, 1)); await act(async () => boton('Todo').props.onClick());
  assert.equal(total(), '0 horas');
});
test('un rango invertido no consulta al servidor', async () => {
  await montar(); await periodo('2026-11-20', '2026-11-01');
  assert.equal(llamadas.length, 1); assert.match(texto(), /no puede ser posterior/);
});
test('muestra carga y no conserva cifras anteriores mientras cambia de periodo', async () => {
  await montar(); let resolver;
  responder = () => new Promise((r) => { resolver = () => r(Response.json(metrica(9))); });
  await act(async () => boton('Todo').props.onClick());
  assert.equal(total(), undefined); assert.match(texto(), /Cargando tiempo de ciclo/);
  await act(async () => resolver()); assert.equal(total(), '9 horas');
});
test('maneja error, reintento, sesión expirada y permiso denegado', async () => {
  responder = () => Response.json({ message: 'Temporalmente no disponible' }, { status: 503 }); await montar();
  assert.match(texto(), /Temporalmente no disponible/);
  responder = () => Response.json(metrica()); await act(async () => boton('Reintentar').props.onClick());
  assert.equal(total(), '5,25 horas');
  for (const [status, patron] of [[401, /Tu sesión expiró/], [403, /No tienes permiso/]]) {
    responder = () => Response.json({}, { status }); await act(async () => (boton('Reintentar') ?? boton('Todo')).props.onClick());
    assert.match(texto(), patron); assert.equal(total(), undefined);
  }
});
test('descarta una respuesta tardía del periodo anterior', async () => {
  const pendientes = []; responder = () => new Promise((r) => pendientes.push(r)); await montar();
  await act(async () => boton('Todo').props.onClick());
  await act(async () => pendientes[1](Response.json(metrica(20))));
  await act(async () => pendientes[0](Response.json(metrica(1))));
  assert.equal(total(), '20 horas');
});
test('un contrato incompleto produce error y el widget aparece en el tablero', async () => {
  responder = () => Response.json({}); await montar(); assert.match(texto(), /indicador inválido/);
  await act(async () => raiz.unmount()); raiz = null;
  responder = () => Response.json(metrica()); await montar(Pagina);
  assert.match(texto(), /Tiempo de ciclo del período/);
  const ids = raiz.root.findAll((n) => typeof n.type === 'string' && n.props.id).map((n) => n.props.id);
  assert.equal(new Set(ids).size, ids.length);
});
