import { before, after, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

// ABC-517: sesión, HTTP y descarga simulados; se montan las tarjetas y los servicios reales.
let vite, Tarjetas, root, responder, llamadas, descargas;
const globals = ['fetch', 'sessionStorage', 'localStorage', 'document'];
const originales = globals.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
const periodo = { desde: '2026-11-08', hasta: '2026-11-14' };
const TIPOS = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const kpis = () => Response.json({ kpis: [{ kpi: 'FPY', unidad: '%', valor: 80, meta: 90, color: 'ROJO' }] });
const archivo = (formato) => new Response('contenido', { headers: { 'Content-Type': TIPOS[formato] } });

before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Tarjetas } = await vite.ssrLoadModule('/src/components/kpis/TarjetasKpi.jsx'));
});
beforeEach(() => {
  llamadas = []; descargas = [];
  responder = (url) => url.pathname.includes('/exportacion/') ? archivo(url.pathname.split('/').pop()) : kpis();
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, opciones) => { llamadas.push({ url: new URL(url), opciones }); return responder(new URL(url)); };
  globalThis.document = { body: { append() {} },
    createElement: () => ({ click() { descargas.push(this.download); }, remove() {} }) };
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
const montar = async (props = {}) => act(async () => { root = Renderer.create(React.createElement(MemoryRouter, null,
  React.createElement(Tarjetas, { area: 'produccion', periodo, ...props }))); });
const boton = (nombre) => root.root.findAllByType('button').find(b => b.props.children === `Exportar ${nombre}`);
const pulsar = async (nombre) => act(async () => { await boton(nombre).props.onClick(); });

for (const area of ['produccion', 'logistica']) {
  test(`${area}: PDF y Excel se descargan con Bearer y el periodo de las tarjetas`, async () => {
    await montar({ area });
    for (const [nombre, formato] of [['PDF', 'pdf'], ['Excel', 'xlsx']]) {
      await pulsar(nombre);
      const { url, opciones } = llamadas.at(-1);
      assert.equal(url.pathname, `/api/${area}/dashboard/kpis/exportacion/${formato}`);
      assert.deepEqual(Object.fromEntries(url.searchParams), periodo);
      assert.equal(opciones.headers.Authorization, 'Bearer token-prueba');
      assert.equal(descargas.at(-1), `kpis-${area}_2026-11-08_a_2026-11-14.${formato}`);
    }
  });
}
test('todo el historial exporta sin fechas', async () => {
  await montar({ periodo: { desde: '', hasta: '' } });
  await pulsar('PDF');
  assert.equal(llamadas.at(-1).url.search, '');
  assert.equal(descargas[0], 'kpis-produccion_historial.pdf');
});
test('un error o un archivo de otro tipo muestra el mensaje y permite reintentar', async () => {
  await montar();
  for (const [respuesta, mensaje] of [[() => Response.json({}, { status: 403 }), /No tienes permiso/],
    [() => Response.json({ message: 'Temporal' }, { status: 503 }), /Temporal/], [() => Response.json({}), /archivo válido/]]) {
    responder = respuesta;
    await pulsar('PDF');
    assert.match(JSON.stringify(root.toJSON()), mensaje);
    assert.equal(boton('PDF').props.disabled, false);
  }
  assert.equal(descargas.length, 0);
});
test('sin KPIs cargados no se puede exportar', async () => {
  responder = () => Response.json({}, { status: 503 });
  await montar();
  assert.equal(boton('PDF').props.disabled, true);
  assert.equal(boton('Excel').props.disabled, true);
});
