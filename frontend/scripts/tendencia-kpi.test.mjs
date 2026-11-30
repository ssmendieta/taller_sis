import { before, after, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { createServer } from 'vite';

let vite, Rutas, root, responder, llamadas, navegar;
const globals = ['fetch', 'document', 'sessionStorage', 'localStorage', '__sesionTendencia'];
const originales = globals.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
function datos(kpi = 'FPY', valores = Array(8).fill(75), extra = {}) {
  return { kpi, unidad: kpi.startsWith('TIEMPO_') ? 'horas' : kpi === 'INCIDENCIAS_RUTA' ? 'por 100' : '%', semanas: valores.length,
    puntos: valores.map((valor, i) => {
      const desde = new Date(Date.UTC(2026, 10, 23) - (valores.length - i - 1) * 7 * 86400000);
      const hasta = new Date(desde.getTime() + 6 * 86400000);
      return { semana: `2026-W${String(49 - valores.length + i).padStart(2, '0')}`, desde: desde.toISOString().slice(0, 10), hasta: hasta.toISOString().slice(0, 10), valor };
    }), ...extra };
}
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' },
    plugins: [{ name: 'sesion-tendencia', enforce: 'pre', transform(_code, id) {
      if (id.replaceAll('\\', '/').endsWith('/context/SesionContext.jsx')) return 'export function useSesion(){return {usuario:globalThis.__sesionTendencia,salir(){}};}';
    } }] });
  ({ default: Rutas } = await vite.ssrLoadModule('/src/routes/AppRoutes.jsx'));
});
beforeEach(() => {
  llamadas = [];
  globalThis.document = { title: '' };
  globalThis.sessionStorage = { getItem: () => 'token-prueba' };
  globalThis.localStorage = { getItem: () => null };
  globalThis.__sesionTendencia = { id: 7, permisos: ['ordenes.consultar', 'logistica.rutas.consultar'] };
  responder = u => u.pathname.endsWith('/metas') ? Response.json(['FPY', 'MERMA', 'TIEMPO_CICLO', 'USO_CAPACIDAD', 'TIEMPO_ATENCION'].map(kpi => ({ kpi, meta: 80 })))
    : Response.json(datos(u.pathname.split('/').at(-2), Array(Number(u.searchParams.get('semanas') ?? 8)).fill(75)));
  globalThis.fetch = async (url, opciones) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/avisos/sin-leer')) return Response.json({ total: 0 });
    llamadas.push({ url: u, opciones }); return responder(u);
  };
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });
after(async () => { await vite?.close(); for (const [k, d] of originales) {
  if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
} });
function Vista() { navegar = useNavigate(); return React.createElement(Rutas); }
const montar = async (ruta = '/produccion/kpis/FPY/tendencia') => act(async () => {
  root = Renderer.create(React.createElement(MemoryRouter, { initialEntries: [ruta] }, React.createElement(Vista)));
});
const texto = () => JSON.stringify(root.toJSON());
const contenido = (n = root.toJSON()) => typeof n === 'string' ? n : n == null ? '' : Array.isArray(n) ? n.map(contenido).join(' ') : contenido(n.children);
const graficos = () => root.root.findAllByProps({ className: 'dash-tendencia-grafico' });
const circulos = () => graficos().flatMap(g => g.findAllByType('circle'));
const series = () => llamadas.filter(c => c.url.pathname.endsWith('/serie-semanal'));
const cambiar = async (id, value) => act(async () => root.root.findByProps({ id }).props.onChange({ target: { value } }));

test('ABC-509: ruta protegida consulta serie y meta reales del cliente con Bearer y fechas', async () => {
  await montar('/produccion/kpis/FPY/tendencia?semanas=4&hasta=2026-11-29');
  assert.equal(series().length, 1);
  assert.equal(series()[0].url.pathname, '/api/produccion/dashboard/kpis/FPY/serie-semanal');
  assert.deepEqual(Object.fromEntries(series()[0].url.searchParams), { semanas: '4', hasta: '2026-11-29' });
  assert.equal(series()[0].opciones.headers.Authorization, 'Bearer token-prueba');
  assert.equal(circulos().length, 4);
  assert.equal(root.root.findAllByProps({ className: 'dash-tendencia-meta' }).length, 1);
  assert.match(texto(), /meta actual de 80%/); assert.match(texto(), /no representa metas históricas/);
  const enlaces = root.root.findAllByType('a').map(a => a.props.href);
  assert.ok(enlaces.includes('/produccion/dashboard'));
  assert.ok(enlaces.includes('/produccion/kpis/FPY?desde=2026-11-23&hasta=2026-11-29'));
  assert.equal(graficos()[0].findByType('svg').props.role, 'img');
});
test('null deja un hueco; cero se dibuja y conserva su valor en la tabla', async () => {
  responder = u => Response.json(u.pathname.endsWith('/metas') ? [{ kpi: 'FPY', meta: 20 }] : datos('FPY', [10, null, 0, 30]));
  await montar('/produccion/kpis/FPY/tendencia?semanas=4');
  assert.equal(circulos().length, 3);
  assert.equal(root.root.findAllByType('path').filter(p => p.props.className === 'dash-tendencia-linea').length, 2);
  const tabla = JSON.stringify(root.root.findByType('table').props.children, (_k, v) => _k === '_owner' ? undefined : v);
  assert.match(texto(), /Sin datos/); assert.ok(tabla.includes('0%'));
});
test('sin meta no dibuja objetivo y todas las semanas null permanecen sin datos', async () => {
  responder = u => Response.json(u.pathname.endsWith('/metas') ? [{ kpi: 'MERMA', meta: null }] : datos('MERMA', Array(8).fill(null)));
  await montar('/produccion/kpis/MERMA/tendencia');
  assert.equal(circulos().length, 0);
  assert.equal(root.root.findAllByProps({ className: 'dash-tendencia-meta' }).length, 0);
  assert.match(texto(), /Sin datos para este KPI/); assert.match(texto(), /Sin meta configurada/);
});

test('ABC-477: merma con valores reales de la serie conserva el hueco y la meta actual', async () => {
  responder = u => Response.json(u.pathname.endsWith('/metas') ? [{ kpi: 'MERMA', meta: 4 }] : datos('MERMA', [20, 5, null]));
  await montar('/produccion/kpis/MERMA/tendencia?semanas=3&hasta=2026-11-22');
  assert.equal(circulos().length, 2);
  assert.match(contenido(), /20%/); assert.match(contenido(), /5%/); assert.match(contenido(), /Sin datos/);
  assert.match(contenido(), /meta actual de 4%/);
});
const fuera = () => circulos().filter(c => c.props.className.includes('dash-tendencia-punto--fuera'));
const estados = () => root.root.findByType('tbody').findAllByType('tr').map(tr => tr.findAllByType('td')[2].props.children)
  .map(c => typeof c === 'string' ? c : c.props.children);
for (const [sentido, esperados, valoresFuera] of [
  ['MAYOR_ES_MEJOR', ['Fuera de meta', 'En meta', 'En meta', '—', 'Fuera de meta'], ['70%', '0%']],
  ['MENOR_ES_MEJOR', ['En meta', 'En meta', 'Fuera de meta', '—', 'En meta'], ['90%']],
]) {
  test(`ABC-529: ${sentido} resalta solo las semanas que no cumplen la meta`, async () => {
    responder = u => Response.json(u.pathname.endsWith('/metas') ? [{ kpi: 'FPY', meta: 80, sentido }] : datos('FPY', [70, 80, 90, null, 0]));
    await montar('/produccion/kpis/FPY/tendencia?semanas=5');
    assert.equal(circulos().length, 4);
    assert.deepEqual(fuera().map(c => c.findByType('title').props.children.match(/: (\S+) \(fuera de meta\)/)[1]), valoresFuera);
    assert.deepEqual(estados(), esperados);
    assert.match(contenido(), /Punto rojo: semana fuera de la meta actual/);
  });
}
test('ABC-529: sin meta o sin sentido no marca ninguna semana', async () => {
  for (const config of [{ kpi: 'FPY', meta: null, sentido: 'MAYOR_ES_MEJOR' }, { kpi: 'FPY', meta: 80 }]) {
    if (root) await act(async () => root.unmount());
    responder = u => Response.json(u.pathname.endsWith('/metas') ? [config] : datos('FPY', [10, 90]));
    await montar('/produccion/kpis/FPY/tendencia?semanas=2');
    assert.equal(circulos().length, 2); assert.equal(fuera().length, 0);
    assert.doesNotMatch(contenido(), /fuera de (la )?meta|En meta/i);
  }
});

test('cambiar indicador mantiene semanas y referencia y consulta el endpoint de Logística', async () => {
  await montar('/logistica/kpis/TIEMPO_ATENCION/tendencia?semanas=4&hasta=2026-11-29');
  await cambiar('tendencia-kpi', 'USO_CAPACIDAD');
  assert.equal(series().at(-1).url.pathname, '/api/logistica/dashboard/kpis/USO_CAPACIDAD/serie-semanal');
  assert.deepEqual(Object.fromEntries(series().at(-1).url.searchParams), { semanas: '4', hasta: '2026-11-29' });
  assert.match(texto(), /Uso de capacidad/);
});
test('el formulario valida 1 a 52 semanas y aplica el nuevo rango desde la dirección', async () => {
  await montar(); await cambiar('tendencia-semanas', '0');
  const aplicar = async () => act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  await aplicar(); assert.equal(series().length, 1); assert.match(texto(), /entre 1 y 52 semanas/);
  await cambiar('tendencia-semanas', '12'); await cambiar('tendencia-hasta', '2026-11-29'); await aplicar();
  assert.deepEqual(Object.fromEntries(series().at(-1).url.searchParams), { semanas: '12', hasta: '2026-11-29' });
  assert.equal(circulos().length, 12);
});
test('respuestas tardías de otro KPI no sustituyen la selección y la carga oculta el gráfico anterior', async () => {
  const pendientes = [];
  responder = u => u.pathname.endsWith('/metas') ? Response.json([]) : new Promise(r => pendientes.push(r));
  await montar(); await cambiar('tendencia-kpi', 'TIEMPO_CICLO');
  assert.match(texto(), /Cargando tendencia/); assert.equal(circulos().length, 0);
  await act(async () => pendientes[1](Response.json(datos('TIEMPO_CICLO', Array(8).fill(12)))));
  await act(async () => pendientes[0](Response.json(datos('FPY', Array(8).fill(999)))));
  assert.match(contenido(), /Tiempo de ciclo/); assert.doesNotMatch(contenido(), /999/);
});
test('errores de sesión, permiso, red y contrato permiten reintentar sin gráfico antiguo', async () => {
  for (const [res, mensaje] of [[Response.json({}, { status: 401 }), /Tu sesión expiró/],
    [Response.json({}, { status: 403 }), /No tienes permiso/],
    [Response.json({ message: 'Temporal' }, { status: 503 }), /Temporal/],
    [Response.json(datos('TIEMPO_CICLO')), /respuesta de la tendencia no es válida/]]) {
    responder = u => u.pathname.endsWith('/metas') ? Response.json([]) : res;
    if (!root) await montar(); else await act(async () => root.root.findByProps({ children: 'Reintentar' }).props.onClick());
    assert.match(texto(), mensaje); assert.equal(circulos().length, 0);
  }
  responder = u => Response.json(u.pathname.endsWith('/metas') ? [] : datos());
  await act(async () => root.root.findByProps({ children: 'Reintentar' }).props.onClick());
  assert.equal(circulos().length, 8);
});
test('KPI inexistente y 404 muestran una salida al tablero sin reintento', async () => {
  await montar('/produccion/kpis/NADA/tendencia');
  assert.equal(llamadas.length, 0); assert.match(texto(), /KPI no encontrado/);
  responder = u => u.pathname.endsWith('/metas') ? Response.json([]) : Response.json({}, { status: 404 });
  await act(async () => navegar('/produccion/kpis/FPY/tendencia'));
  assert.match(texto(), /KPI no encontrado/); assert.doesNotMatch(texto(), /Reintentar/);
});
test('sin permiso no consulta la serie ni las metas', async () => {
  globalThis.__sesionTendencia = { id: 7, permisos: [] }; await montar();
  assert.equal(llamadas.length, 0); assert.match(texto(), /Acceso denegado/);
});
