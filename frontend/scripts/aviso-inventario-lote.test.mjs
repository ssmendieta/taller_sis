import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import Renderer, { act } from "react-test-renderer";
import { createServer } from "vite";

// ABC-440: estado del aviso a Inventarios en la tabla de lotes de la orden.
let vite;
let AvisoInventarioLote;
let servicio;
let root;
const fetchOriginal = globalThis.fetch;
const sessionOriginal = globalThis.sessionStorage;
const localOriginal = globalThis.localStorage;

before(async () => {
  vite = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true, include: [] },
    esbuild: { jsx: "automatic" },
  });
  ({ default: AvisoInventarioLote } = await vite.ssrLoadModule("/src/components/ordenes/AvisoInventarioLote.jsx"));
  servicio = await vite.ssrLoadModule("/src/services/lotesService.js");
});

afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  root = null;
  globalThis.fetch = fetchOriginal;
  globalThis.sessionStorage = sessionOriginal;
  globalThis.localStorage = localOriginal;
});

after(async () => {
  await vite?.close();
});

async function render(aviso) {
  await act(async () => {
    root = Renderer.create(React.createElement(AvisoInventarioLote, { aviso }));
  });
  return JSON.stringify(root.toJSON());
}

const insignia = () => root.root.findAll((n) => n.type === "span" && String(n.props.className).includes("ts-badge"));

test("publicado: insignia verde con la fecha de publicación (hora de Bolivia)", async () => {
  const texto = await render({ estado: "PUBLICADO", fecha: "2026-11-20T14:05:00.000Z", intentos: 1, error: null, proximoIntento: null });
  assert.equal(insignia()[0].props.className, "ts-badge ts-badge--aviso-PUBLICADO");
  assert.match(texto, /Publicado/);
  assert.match(texto, /Publicado el 20\/11\/2026 10:05/);
});

test("pendiente: insignia con la fecha en que se registró el aviso", async () => {
  const texto = await render({ estado: "PENDIENTE", fecha: "2026-11-20T14:00:00.000Z", intentos: 0, error: null, proximoIntento: null });
  assert.equal(insignia()[0].props.className, "ts-badge ts-badge--aviso-PENDIENTE");
  assert.match(texto, /Pendiente/);
  assert.match(texto, /Registrado el 20\/11\/2026 10:00/);
});

test("error: insignia roja con último intento, cantidad de intentos, motivo y próximo reintento", async () => {
  const texto = await render({
    estado: "ERROR", fecha: "2026-11-20T14:01:00.000Z", intentos: 2,
    error: "Pub/Sub no disponible", proximoIntento: "2026-11-20T14:03:00.000Z",
  });
  assert.equal(insignia()[0].props.className, "ts-badge ts-badge--aviso-ERROR");
  assert.match(texto, /Error/);
  assert.match(texto, /Último intento el 20\/11\/2026 10:01/);
  assert.match(texto, /2 intentos/);
  assert.match(texto, /Pub\/Sub no disponible/);
  assert.match(texto, /Se reintentará el 20\/11\/2026 10:03/);
});

test("un solo intento fallido se escribe en singular", async () => {
  const texto = await render({ estado: "ERROR", fecha: "2026-11-20T14:01:00.000Z", intentos: 1, error: "timeout", proximoIntento: null });
  assert.match(texto, /1 intento\)/);
  assert.doesNotMatch(texto, /Se reintentará/);
});

test("lote sin aviso: lo indica sin insignia", async () => {
  for (const aviso of [null, undefined, { estado: "DESCONOCIDO" }]) {
    const texto = await render(aviso);
    assert.equal(insignia().length, 0);
    assert.match(texto, /Sin aviso a Inventarios/);
    await act(async () => { root.unmount(); });
    root = null;
  }
});

test("el ícono acompaña al color y la insignia explica el estado al pasar el mouse", async () => {
  await render({ estado: "PUBLICADO", fecha: "2026-11-20T14:05:00.000Z", intentos: 1 });
  const [badge] = insignia();
  assert.equal(badge.props.title, "Inventarios ya recibió el aviso");
  assert.ok(badge.findAll((n) => n.props["aria-hidden"] === "true").length === 1);
});

test("describirAvisoInventario: error sin mensaje y fecha ausente no rompen la pantalla", async () => {
  assert.equal(servicio.describirAvisoInventario(null), null);
  assert.deepEqual(servicio.describirAvisoInventario({ estado: "ERROR", intentos: "3" }), {
    estado: "ERROR", ...servicio.ESTADOS_AVISO_INVENTARIO.ERROR,
    fecha: null, intentos: 3, error: "Error desconocido", proximoIntento: null,
  });
  const texto = await render({ estado: "PENDIENTE" });
  assert.match(texto, /Registrado el —/);
});

test("listarLotesOrden entrega el aviso de cada lote tal como lo envía el backend", async () => {
  globalThis.sessionStorage = { getItem: (clave) => (clave === "accessToken" ? "token-prueba" : null) };
  globalThis.localStorage = { getItem: () => null };
  let pedido;
  globalThis.fetch = async (url, opciones) => {
    pedido = { url: String(url), opciones };
    return new Response(JSON.stringify([
      { id: "4", codigo: "L-1", aviso: { estado: "PUBLICADO", fecha: "2026-11-20T14:05:00.000Z", intentos: 1 } },
      { id: "5", codigo: "L-ANTIGUO", aviso: null },
    ]), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const lotes = await servicio.listarLotesOrden("ORD-7");
  assert.match(pedido.url, /\/api\/produccion\/lotes\/orden\/ORD-7$/);
  assert.equal(pedido.opciones.headers.Authorization, "Bearer token-prueba");
  assert.deepEqual(lotes.map((l) => [l.codigo, l.aviso?.estado ?? null]), [["L-1", "PUBLICADO"], ["L-ANTIGUO", null]]);
});
