import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

let vite, Widget, raiz;
const periodo = { desde: '2026-11-01', hasta: '2026-11-15' };
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Widget } = await vite.ssrLoadModule('/src/components/logistica/dashboard/WidgetEntregasATiempo.jsx'));
});
afterEach(async () => { if (raiz) await act(async () => raiz.unmount()); raiz = null; });
after(async () => vite?.close());
const textoDe = (n) => typeof n === 'string' ? n : n.children.map(textoDe).join(' ');
const texto = () => textoDe(raiz.root);
const montar = async (puntualidad, extra = {}) => act(async () => {
  raiz = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(Widget, { puntualidad, periodo, ...extra })));
});

test('ABC-483: presenta el porcentaje y conteos recibidos, sin recalcularlos', async () => {
  await montar({ porcentaje: 66.67, a_tiempo: 2, entregadas: 3 });
  assert.match(texto(), /66,67%/); assert.match(texto(), /2 de 3 entregas realizadas/);
  assert.match(texto(), /hora de Bolivia/);
  assert.equal(raiz.root.findByType('a').props.href, '/logistica/kpis/ENTREGAS_A_TIEMPO?desde=2026-11-01&hasta=2026-11-15');
});
test('cero por ciento es válido cuando todas las entregas llegaron tarde', async () => {
  await montar({ porcentaje: 0, a_tiempo: 0, entregadas: 5 });
  assert.match(texto(), /0%/); assert.doesNotMatch(texto(), /Sin datos/);
});
test('sin entregas muestra sin datos, sin inventar un cero', async () => {
  await montar({ porcentaje: null, a_tiempo: 0, entregadas: 0 });
  assert.match(texto(), /Sin datos/); assert.match(texto(), /Sin entregas realizadas/);
  assert.equal(raiz.root.findAllByType('a').length, 0);
});
test('durante una nueva consulta oculta el valor del periodo anterior', async () => {
  await montar({ porcentaje: 100, a_tiempo: 5, entregadas: 5 }, { cargando: true });
  assert.match(texto(), /Cargando puntualidad/); assert.doesNotMatch(texto(), /100%/);
});
test('todo el historial elimina los parámetros del enlace al detalle', async () => {
  await montar({ porcentaje: 100, a_tiempo: 5, entregadas: 5 }, { periodo: { desde: '', hasta: '' } });
  assert.equal(raiz.root.findByType('a').props.href, '/logistica/kpis/ENTREGAS_A_TIEMPO');
});
