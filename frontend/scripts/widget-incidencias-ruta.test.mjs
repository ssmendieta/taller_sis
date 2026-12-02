import { before, after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
let vite, Widget, root;
const periodo = { desde: '2026-11-01', hasta: '2026-11-30' };
const datos = { promedio: 1.5, rutas_despachadas: 2, incidencias: 3, unidad: 'incidencias/ruta' };
const tasa = { por_100: 50, incidencias: 3, entregas: 6, unidad: 'por 100' };
const porTipo = { RETRASO: 2, AVERIA_VEHICULO: 1, CLIENTE_AUSENTE: 0, DIRECCION_INCORRECTA: 0, CARGA_DANADA: 0, OTRO: 0 };
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Widget } = await vite.ssrLoadModule('/src/components/logistica/dashboard/WidgetIncidenciasRuta.jsx'));
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });
after(async () => { await vite?.close(); });
const montar = async (extra = {}) => act(async () => { root = Renderer.create(React.createElement(MemoryRouter, null,
  React.createElement(Widget, { periodo, datos, tasa, porTipo, ...extra }))); });
const texto = () => JSON.stringify(root.toJSON());
test('ABC-487: muestra promedio y denominadores del backend y conserva el rango y vista en el detalle', async () => {
  await montar(); assert.match(texto(), /1,5 incidencias\/ruta/); assert.match(texto(), /3 incidencias en 2 rutas/);
  const u = new URL(root.root.findByType('a').props.href, 'http://prueba');
  assert.equal(u.pathname, '/logistica/kpis/INCIDENCIAS_RUTA');
  assert.deepEqual(Object.fromEntries(u.searchParams), { vista: 'promedio', ...periodo });
});
test('cero con rutas es válido; sin rutas muestra sin datos y no ofrece un detalle vacío', async () => {
  await montar({ datos: { ...datos, promedio: 0, incidencias: 0 } }); assert.match(texto(), /0 incidencias\/ruta/);
  await act(async () => root.unmount()); root = null;
  await montar({ datos: { ...datos, promedio: null, incidencias: 0, rutas_despachadas: 0 } });
  assert.match(texto(), /Sin rutas despachadas/); assert.equal(root.root.findAllByType('a').length, 0);
});
test('durante la carga oculta el promedio anterior', async () => {
  await montar({ cargando: true }); assert.match(texto(), /Cargando incidencias/); assert.doesNotMatch(texto(), /1,5/);
});
test('un contrato antiguo o de tasa no se convierte en un promedio falso', async () => {
  await montar({ datos: { por_100: 50, incidencias: 3, entregas: 6, unidad: 'por 100' } });
  assert.match(texto(), /todavía no está disponible/); assert.equal(root.root.findAllByType('a').length, 0);
});
test('Todo elimina fechas y mantiene la vista de promedio', async () => {
  await montar({ periodo: { desde: '', hasta: '' } });
  assert.equal(root.root.findByType('a').props.href, '/logistica/kpis/INCIDENCIAS_RUTA?vista=promedio');
});
test('ABC-533: distingue promedio y tasa recibidos, muestra los seis tipos incluidos los ceros', async () => {
  await montar();
  assert.match(texto(), /1,5 incidencias\/ruta/); assert.match(texto(), /50 por 100/);
  assert.match(texto(), /3 incidencias \/ 6 paradas no anuladas × 100/);
  const filas = root.root.findByType('tbody').findAllByType('tr');
  assert.equal(filas.length, 6);
  assert.deepEqual(filas.map(f => f.findByType('td').children.join('')), ['2', '1', '0', '0', '0', '0']);
});
test('ABC-533: rutas con incidencias y sin paradas conservan el promedio, sin inventar tasa cero', async () => {
  await montar({ tasa: { ...tasa, por_100: null, entregas: 0 } });
  assert.match(texto(), /1,5 incidencias\/ruta/); assert.match(texto(), /Sin paradas para calcular la tasa/);
  assert.doesNotMatch(texto(), /NaN|Infinity|0 por 100/);
});
test('ABC-533: datos antiguos sin desglose no se rellenan con ceros', async () => {
  await montar({ porTipo: undefined });
  assert.match(texto(), /desglose por tipo todavía no está disponible/);
  assert.equal(root.root.findAllByType('table').length, 0);
});
