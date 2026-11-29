import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const keys = ['document', 'sessionStorage', 'localStorage', 'fetch'];
const originales = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
let vite, Widget, Pagina, raiz, llamadas, responder;
const datos = (porcentaje = 80, a_tiempo = 8, total_finalizadas = 10) => ({
  cumplimiento_fecha: { porcentaje, a_tiempo, total_finalizadas, unidad: '%' },
  tiempo_ciclo: { promedio_horas: 2, ordenes_evaluadas: 10 },
  calidad: { fpy: null, total_evaluado: 0, unidades_conformes_primera: 0, unidades_recuperadas: 0, porcentaje_conformes: 0 },
});
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Widget } = await vite.ssrLoadModule('/src/components/produccion/WidgetCumplimientoFecha.jsx'));
  ({ default: Pagina } = await vite.ssrLoadModule('/src/pages/DashboardProduccionPage.jsx'));
});
beforeEach(() => {
  llamadas = []; responder = () => Response.json(datos());
  globalThis.document = { title: '' };
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    if (!u.pathname.endsWith('/dashboard/metricas')) return Response.json({ kpis: [] });
    llamadas.push({ u, opciones }); return responder();
  };
});
afterEach(async () => { if (raiz) await act(async () => raiz.unmount()); raiz = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
const textoDe = (n) => typeof n === 'string' ? n : n.children.map(textoDe).join(' ');
const texto = () => textoDe(raiz.root);
const total = () => raiz.root.findAllByProps({ className: 'dash-grafico-total' }).map(textoDe)[0];
const boton = (t) => raiz.root.findAll((n) => n.type === 'button' && textoDe(n).includes(t))[0];
const montar = async (C = Widget) => act(async () => { raiz = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(C))); });

test('ABC-463: muestra porcentaje y numerador/denominador del backend', async () => {
  await montar(); assert.equal(total(), '80%'); assert.match(texto(), /8 de 10 órdenes finalizadas/);
  assert.equal(llamadas[0].opciones.headers.Authorization, 'Bearer token-prueba');
});
test('el filtro y el enlace al detalle conservan el mismo rango', async () => {
  await montar();
  for (const [campo, value] of [['desde', '2026-11-01'], ['hasta', '2026-11-15']]) {
    await act(async () => raiz.root.findByProps({ id: `cumplimiento-fecha-${campo}` }).props.onChange({ target: { value } }));
  }
  await act(async () => raiz.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  assert.equal(llamadas.at(-1).u.search, '?desde=2026-11-01&hasta=2026-11-15');
  assert.equal(raiz.root.findByType('a').props.href, '/produccion/kpis/CUMPLIMIENTO_FECHA?desde=2026-11-01&hasta=2026-11-15');
});
test('distingue sin finalizadas, cero por ciento y cien por ciento', async () => {
  responder = () => Response.json(datos(null, 0, 0)); await montar();
  assert.equal(total(), 'Sin datos'); assert.match(texto(), /Sin órdenes finalizadas/);
  responder = () => Response.json(datos(0, 0, 10)); await act(async () => boton('Todo').props.onClick());
  assert.equal(total(), '0%');
  responder = () => Response.json(datos(100, 10, 10)); await act(async () => boton('Últimos 7').props.onClick());
  assert.equal(total(), '100%');
});
test('muestra error, permite reintentar y rechaza datos inválidos', async () => {
  responder = () => Response.json({}, { status: 403 }); await montar(); assert.match(texto(), /No tienes permiso/);
  responder = () => Response.json(datos()); await act(async () => boton('Reintentar').props.onClick());
  assert.equal(total(), '80%');
  responder = () => Response.json({}); await act(async () => boton('Todo').props.onClick());
  assert.match(texto(), /indicador inválido/); assert.equal(total(), undefined);
});
test('convive con los otros widgets en el tablero sin controles duplicados', async () => {
  await montar(Pagina); assert.match(texto(), /Cumplimiento de fecha del período/);
  const ids = raiz.root.findAll((n) => typeof n.type === 'string' && n.props.id).map((n) => n.props.id);
  assert.equal(new Set(ids).size, ids.length);
});
