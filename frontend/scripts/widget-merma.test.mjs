import { before, after, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

// ABC-477: widget y cliente reales, con HTTP controlado. PostgreSQL se verifica aparte.
let vite, Widget, root, merma, peticiones, estado;
const originales = Object.fromEntries(['fetch', 'sessionStorage', 'localStorage'].map(k => [k, globalThis[k]]));
const material = (extra = {}) => ({ material_id: '1', material_codigo: 'MP-1', material_nombre: 'Harina', unidad: 'kg',
  perdida: 5, consumo: 100, porcentaje: 5, motivo: null, ...extra });
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } });
  ({ default: Widget } = await vite.ssrLoadModule('/src/components/produccion/WidgetMerma.jsx'));
});
beforeEach(() => {
  merma = { porcentaje: 5, materiales_con_consumo: 1, materiales_sin_consumo: 1, unidad: '%', por_material: [material(),
    material({ material_id: '2', material_codigo: 'MP-2', material_nombre: 'Aceite', unidad: 'l', perdida: 2, consumo: 0, porcentaje: null, motivo: 'SIN_CONSUMO' })] };
  peticiones = []; estado = 200;
  globalThis.sessionStorage = { getItem: () => 'lectura' }; globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, opciones) => {
    peticiones.push({ url: new URL(url), opciones });
    return Response.json(estado === 200 ? { merma } : { message: 'Error de QA' }, { status: estado });
  };
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });
after(async () => { await vite?.close(); Object.assign(globalThis, originales); });
const texto = (n = root.toJSON()) => n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(texto).join(' ') : texto(n.children);
const montar = () => act(async () => { root = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(Widget))); });
const boton = etiqueta => root.root.find(n => n.type === 'button' && n.children.includes(etiqueta));
test('muestra el porcentaje real y el desglose con unidades y exclusión por falta de consumo', async () => {
  await montar();
  assert.match(texto(), /5%/); assert.match(texto(), /MP-1 · Harina/); assert.match(texto(), /MP-2 · Aceite/);
  assert.match(texto(), /Sin consumo \(no entra al cálculo\)/);
  assert.equal(root.root.findByType('tbody').findAllByType('tr').length, 2);
  assert.equal(peticiones[0].opciones.headers.Authorization, 'Bearer lectura');
});
test('sin consumo sigue mostrando las pérdidas excluidas y permite abrir su detalle', async () => {
  merma = { ...merma, porcentaje: null, materiales_con_consumo: 0, por_material: [merma.por_material[1]] };
  await montar(); assert.match(texto(), /Sin consumo comparable/); assert.match(texto(), /MP-2 · Aceite/);
  assert.equal(root.root.findByType('a').children.join(''), 'Ver materiales');
  assert.doesNotMatch(texto(), /NaN|Infinity|0%/);
});
test('cero con consumo es un porcentaje válido, diferente de ausencia de datos', async () => {
  merma = { ...merma, porcentaje: 0, materiales_sin_consumo: 0, por_material: [material({ perdida: 0, porcentaje: 0 })] };
  await montar(); assert.match(texto(), /0%/); assert.doesNotMatch(texto(), /Sin consumo comparable/);
});
test('el rango manual se envía al backend y el detalle conserva las mismas fechas; Todo las elimina', async () => {
  await montar();
  for (const [id, valor] of [['merma-desde', '2026-11-01'], ['merma-hasta', '2026-11-30']]) {
    await act(async () => root.root.findByProps({ id }).props.onChange({ target: { value: valor } }));
  }
  await act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  assert.deepEqual(Object.fromEntries(peticiones.at(-1).url.searchParams), { desde: '2026-11-01', hasta: '2026-11-30' });
  assert.equal(root.root.findByType('a').props.href, '/produccion/kpis/MERMA?desde=2026-11-01&hasta=2026-11-30');
  await act(async () => boton('Todo').props.onClick());
  assert.equal(root.root.findByType('a').props.href, '/produccion/kpis/MERMA');
});
for (const [codigo, mensaje] of [[401, /Tu sesión expiró/], [403, /No tienes permiso/], [500, /Error de QA/]]) {
  test(`un error ${codigo} al cambiar periodo oculta los valores anteriores y permite reintentar`, async () => {
    await montar(); estado = codigo;
    await act(async () => boton('Todo').props.onClick());
    assert.match(texto(), mensaje); assert.doesNotMatch(texto(), /MP-1|5%/);
    estado = 200; await act(async () => boton('Reintentar').props.onClick());
    assert.match(texto(), /MP-1 · Harina/);
  });
}
