import { before, after, beforeEach, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import Renderer, { act } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";

// ABC-358/ABC-366: consulta separada de demandas recibidas y planificables.
let vite, Pagina, root, llamadas, respuesta;
const originales = Object.fromEntries(
  ["fetch", "document", "sessionStorage", "localStorage"].map((k) => [k, globalThis[k]]),
);
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const demandaPrueba = (id, cambios = {}) => ({
  id,
  origen: "VENTAS",
  demandaExternaId: `ORD-${id}`,
  fechaRequerida: "2026-11-20",
  estado: "RECIBIDA",
  recibidaEn: "2026-11-06T00:00:00.000Z",
  confirmadaEn: null,
  items: [
    { id: 10 + id, productoCodigo: "PROD-PAN", cantidad: 50, unidad: "UNIDAD" },
    { id: 20 + id, productoCodigo: "PROD-HARINA", cantidad: 10.5, unidad: "KG" },
  ],
  ...cambios,
});

before(async () => {
  vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    esbuild: { jsx: "automatic" },
    plugins: [
      {
        name: "sesion-demandas-prueba",
        enforce: "pre",
        transform(_code, id) {
          if (id.replaceAll("\\", "/").endsWith("/context/SesionContext.jsx")) {
            return "export function useSesion(){return {usuario: globalThis.__usuarioDemandas};}";
          }
        },
      },
    ],
  });
  ({ default: Pagina } = await vite.ssrLoadModule("/src/pages/DemandasPage.jsx"));
});

beforeEach(() => {
  llamadas = [];
  respuesta = (params) =>
    json({
      items: [
        demandaPrueba(1),
        demandaPrueba(2, {
          origen: "FACTURACION",
          demandaExternaId: "FAC-99",
          estado: "CONFIRMADA",
          confirmadaEn: "2026-11-06T02:00:00.000Z",
        }),
      ],
      total: 12,
      page: Number(params.get("page") || 1),
      limit: Number(params.get("limit") || 10),
      totalPages: 2,
    });

  globalThis.document = { title: "" };
  globalThis.sessionStorage = {
    getItem: (k) => (k === "accessToken" ? "token-demanda" : null),
  };
  globalThis.localStorage = { getItem: () => null };
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar"] };
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url, "http://localhost");
    llamadas.push({
      path: u.pathname,
      params: u.searchParams,
      auth: opts.headers?.Authorization,
    });
    return respuesta(u.searchParams, u.pathname);
  };
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
});

after(async () => {
  await vite?.close();
  Object.assign(globalThis, originales);
  delete globalThis.__usuarioDemandas;
});

async function montar() {
  await act(async () => {
    root = Renderer.create(React.createElement(MemoryRouter, null, React.createElement(Pagina)));
  });
}

const texto = () => JSON.stringify(root.toJSON());
const ultima = () => Object.fromEntries(llamadas.at(-1).params);

async function cambiar(id, value) {
  await act(async () => {
    root.root.findByProps({ id }).props.onChange({ target: { value } });
  });
}

async function aplicar() {
  const form = root.root.find((n) => n.type === "form");
  await act(async () => form.props.onSubmit({ preventDefault() {} }));
}

const boton = (etiqueta) =>
  root.root.find(
    (n) =>
      n.type === "button" &&
      (n.children?.includes?.(etiqueta) ||
        n.children?.some?.((c) => typeof c === "string" && c.trim() === etiqueta)),
  );

test("carga la primera página por el gateway con el token", async () => {
  await montar();
  assert.equal(llamadas[0].path, "/api/produccion/demandas");
  assert.equal(llamadas[0].auth, "Bearer token-demanda");
  assert.deepEqual(ultima(), { page: "1", limit: "10" });
  assert.match(texto(), /Listado de demandas \(12\)/);
  assert.match(texto(), /ORD-1/);
  assert.match(texto(), /PROD-PAN/);
  assert.match(texto(), /Recibida/);
  assert.match(texto(), /FAC-99/);
});

test("envía los filtros combinados de origen y estado y vuelve a la página 1", async () => {
  await montar();
  await cambiar("filtro-demanda-origen", "VENTAS");
  await cambiar("filtro-demanda-estado", "RECIBIDA");
  await aplicar();
  assert.deepEqual(ultima(), {
    page: "1",
    limit: "10",
    origen: "VENTAS",
    estado: "RECIBIDA",
  });
});

test("al cambiar de página conserva los filtros aplicados", async () => {
  await montar();
  await cambiar("filtro-demanda-origen", "VENTAS");
  await aplicar();
  await act(async () => boton("Siguiente").props.onClick());
  assert.deepEqual(ultima(), { page: "2", limit: "10", origen: "VENTAS" });
});

test("limpiar filtros vuelve a la consulta inicial sin filtros", async () => {
  await montar();
  await cambiar("filtro-demanda-origen", "FACTURACION");
  await aplicar();
  assert.equal(ultima().origen, "FACTURACION");
  await act(async () => boton("Limpiar filtros").props.onClick());
  assert.deepEqual(ultima(), { page: "1", limit: "10" });
});

test("sin resultados muestra el estado vacío", async () => {
  respuesta = () => json({ items: [], total: 0, page: 1, limit: 10, totalPages: 0 });
  await montar();
  assert.match(texto(), /No se encontraron demandas con los filtros seleccionados/);
});

test("un error de red se muestra y permite reintentar", async () => {
  respuesta = () => json({ message: "Error interno del servidor" }, 500);
  await montar();
  assert.match(texto(), /Error interno del servidor/);
  respuesta = (params) =>
    json({
      items: [demandaPrueba(1)],
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
    });
  await act(async () => boton("Reintentar").props.onClick());
  assert.match(texto(), /Listado de demandas \(1\)/);
});

test("sin permiso no consulta y muestra aviso de restricción", async () => {
  globalThis.__usuarioDemandas = { id: "9", permisos: ["otra.cosa"] };
  await montar();
  assert.equal(llamadas.length, 0);
  assert.match(texto(), /No tienes permiso para consultar demandas/);
});

test("ABC-366 separa planificables y consume el endpoint que fuerza CONFIRMADA", async () => {
  respuesta = (params, path) => {
    if (path === "/api/produccion/demandas/planificables") {
      return json({
        items: [demandaPrueba(7, {
          estado: "CONFIRMADA",
          demandaExternaId: "PED-CONFIRMADA-7",
          confirmadaEn: "2026-11-07T10:00:00.000Z",
        })],
        total: 1,
        page: Number(params.get("page") || 1),
        limit: Number(params.get("limit") || 10),
        totalPages: 1,
      });
    }
    return json({ items: [demandaPrueba(1)], total: 1, page: 1, limit: 10, totalPages: 1 });
  };

  await montar();
  await act(async () => boton("Planificables").props.onClick());

  assert.equal(llamadas.at(-1).path, "/api/produccion/demandas/planificables");
  assert.deepEqual(ultima(), { page: "1", limit: "10" });
  assert.match(texto(), /Demandas planificables \(1\)/);
  assert.match(texto(), /PED-CONFIRMADA-7/);
  assert.match(texto(), /Solo se muestran demandas confirmadas/);
  assert.equal(root.root.findAllByProps({ id: "filtro-demanda-estado" }).length, 0);
});

test("ABC-366 filtra planificables por origen y conserva la paginación", async () => {
  respuesta = (params, path) => json({
    items: [demandaPrueba(8, { estado: "CONFIRMADA", confirmadaEn: "2026-11-07T11:00:00.000Z" })],
    total: path.endsWith("/planificables") ? 12 : 1,
    page: Number(params.get("page") || 1),
    limit: Number(params.get("limit") || 10),
    totalPages: path.endsWith("/planificables") ? 2 : 1,
  });

  await montar();
  await act(async () => boton("Planificables").props.onClick());
  await cambiar("filtro-demanda-origen", "FACTURACION");
  await aplicar();
  assert.deepEqual(ultima(), { page: "1", limit: "10", origen: "FACTURACION" });
  assert.equal(ultima().estado, undefined);

  await act(async () => boton("Siguiente").props.onClick());
  assert.deepEqual(ultima(), { page: "2", limit: "10", origen: "FACTURACION" });
});

test("ABC-366 muestra un vacío específico cuando no existen confirmadas", async () => {
  respuesta = (_params, path) => path.endsWith("/planificables")
    ? json({ items: [], total: 0, page: 1, limit: 10, totalPages: 0 })
    : json({ items: [demandaPrueba(1)], total: 1, page: 1, limit: 10, totalPages: 1 });

  await montar();
  await act(async () => boton("Planificables").props.onClick());
  assert.match(texto(), /No se encontraron demandas confirmadas disponibles para planificar/);
});

// ABC-446: acción "Crear orden" sobre demandas planificables.
async function abrirPlanificables(items) {
  respuesta = (params, path) => {
    if (path.includes("/ordenes/desde-demanda/")) return respuestaCrear(path);
    return json({ items: items(), total: items().length, page: 1, limit: 10, totalPages: 1 });
  };
  await montar();
  await act(async () => boton("Planificables").props.onClick());
}
let respuestaCrear;
const planificable = (orden = null) => demandaPrueba(5, { estado: "CONFIRMADA", items: [
  { id: 51, productoCodigo: "PROD-PAN", cantidad: "50.0000", unidad: "unidad", orden },
] });
const botonesCrear = () => root.root.findAll((n) => n.type === "button" && n.children.includes("Crear orden"));

test("ABC-446 sin permiso ordenes.crear no muestra la acción", async () => {
  await abrirPlanificables(() => [planificable()]);
  assert.equal(botonesCrear().length, 0);
});

test("ABC-446 confirma, crea la orden, enlaza y refresca planificables", async () => {
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar", "ordenes.crear"] };
  let creada = false;
  respuestaCrear = () => { creada = true; return json({ id: 77, codigo: "ORD-2026-00077" }, 201); };
  await abrirPlanificables(() => (creada ? [] : [planificable()]));
  await act(async () => botonesCrear()[0].props.onClick());
  assert.match(texto(), /Crear orden de producción/);
  assert.match(texto(), /50.0000 unidad de PROD-PAN/);
  const confirmar = () => botonesCrear().at(-1);
  // Doble clic: solo un envío.
  await act(async () => { confirmar().props.onClick(); confirmar().props.onClick(); });
  const posts = llamadas.filter((l) => l.path.endsWith("/ordenes/desde-demanda/5"));
  assert.equal(posts.length, 1);
  assert.match(texto(), /Se creó la orden ORD-2026-00077/);
  assert.ok(root.root.findAll((n) => n.props?.to === "/ordenes/77").length >= 1);
  assert.match(texto(), /No se encontraron demandas confirmadas/);
});

test("ABC-446 envía el producto elegido y un 409 muestra el error y refresca", async () => {
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar", "ordenes.crear"] };
  let cuerpo;
  const fetchBase = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => { if (opts.method === "POST") cuerpo = JSON.parse(opts.body); return fetchBase(url, opts); };
  respuestaCrear = () => json({ message: "La demanda 5 ya tiene la orden ORD-2026-00070 para el producto 'PROD-PAN'" }, 409);
  await abrirPlanificables(() => [planificable()]);
  const antes = llamadas.length;
  await act(async () => botonesCrear()[0].props.onClick());
  await act(async () => botonesCrear().at(-1).props.onClick());
  assert.deepEqual(cuerpo, { producto_codigo: "PROD-PAN" });
  assert.match(texto(), /ya tiene la orden ORD-2026-00070/);
  assert.ok(llamadas.slice(antes).some((l) => l.path.endsWith("/demandas/planificables")));
});

test("ABC-446 el rechazo se muestra dentro de la ventana de confirmación", async () => {
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar", "ordenes.crear"] };
  respuestaCrear = () => json({ message: "La fecha programada no puede ser anterior a hoy" }, 400);
  await abrirPlanificables(() => [planificable()]);
  await act(async () => botonesCrear()[0].props.onClick());
  await act(async () => botonesCrear().at(-1).props.onClick());

  const dialogo = root.root.findByProps({ role: "dialog" });
  const alerta = dialogo.findByProps({ role: "alert" });
  assert.deepEqual(alerta.children, ["La fecha programada no puede ser anterior a hoy"]);
  assert.equal(root.root.findAllByProps({ role: "alert" }).length, 1);

  // Al cancelar se cierra la ventana y el error no queda en la página.
  await act(async () => boton("Cancelar").props.onClick());
  assert.equal(root.root.findAllByProps({ role: "dialog" }).length, 0);
  assert.equal(root.root.findAllByProps({ role: "alert" }).length, 0);
});

test("ABC-446 un producto con orden muestra el enlace en lugar del botón", async () => {
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar", "ordenes.crear"] };
  await abrirPlanificables(() => [planificable({ id: "9", codigo: "ORD-2026-00009" })]);
  assert.equal(botonesCrear().length, 0);
  assert.ok(root.root.findAll((n) => n.props?.to === "/ordenes/9").length >= 1);
});

test("ABC-446 en demandas recibidas no se ofrece crear orden", async () => {
  globalThis.__usuarioDemandas = { id: "1", permisos: ["ordenes.consultar", "ordenes.crear"] };
  await montar();
  assert.equal(botonesCrear().length, 0);
});

// ABC-434: estado del aviso a Ventas (DemandaAtendida.v1) de cada demanda.
const textoDe = (nodo) => (typeof nodo === "string" ? nodo : (nodo.children || []).map(textoDe).join(" "));
const filaDe = (externa) => root.root.find((n) => n.type === "tr" && textoDe(n).includes(externa));
const celdaAviso = (externa) => textoDe(filaDe(externa).findAllByType("td").at(-1));
const insigniasAviso = (externa) =>
  filaDe(externa).findAll((n) => n.type === "span" && String(n.props.className).includes("ts-badge--aviso-"));

async function montarConAvisos() {
  respuesta = () => json({
    items: [
      demandaPrueba(1, { demandaExternaId: "PUB-1", estado: "CONFIRMADA",
        aviso: { estado: "PUBLICADO", fecha: "2026-11-25T14:00:04.000Z", intentos: 1, error: null, proximoIntento: null } }),
      demandaPrueba(2, { demandaExternaId: "PEN-2", estado: "CONFIRMADA",
        aviso: { estado: "PENDIENTE", fecha: "2026-11-25T14:00:00.000Z", intentos: 0, error: null, proximoIntento: null } }),
      demandaPrueba(3, { demandaExternaId: "ERR-3", estado: "CONFIRMADA",
        aviso: { estado: "ERROR", fecha: "2026-11-25T14:02:00.000Z", intentos: 3, error: "Pub/Sub no disponible",
          proximoIntento: "2026-11-25T14:06:00.000Z" } }),
      demandaPrueba(4, { demandaExternaId: "SIN-4", aviso: null }),
    ],
    total: 4, page: 1, limit: 10, totalPages: 1,
  });
  await montar();
}

test("ABC-434 la tabla tiene la columna del aviso a Ventas", async () => {
  await montarConAvisos();
  assert.ok(root.root.findAll((n) => n.type === "th" && n.children.includes("Aviso a Ventas")).length === 1);
});

test("ABC-434 publicado: insignia con la fecha de publicación en hora de Bolivia", async () => {
  await montarConAvisos();
  assert.equal(insigniasAviso("PUB-1")[0].props.className, "ts-badge ts-badge--aviso-PUBLICADO");
  assert.equal(insigniasAviso("PUB-1")[0].props.title, "Ventas ya recibió el aviso");
  assert.match(celdaAviso("PUB-1"), /Publicado el 25\/11\/2026 10:00/);
});

test("ABC-434 pendiente: insignia con la fecha en que se registró el aviso", async () => {
  await montarConAvisos();
  assert.equal(insigniasAviso("PEN-2")[0].props.className, "ts-badge ts-badge--aviso-PENDIENTE");
  assert.match(celdaAviso("PEN-2"), /Registrado el 25\/11\/2026 10:00/);
});

test("ABC-434 error: insignia con intentos, motivo y próximo reintento", async () => {
  await montarConAvisos();
  assert.equal(insigniasAviso("ERR-3")[0].props.className, "ts-badge ts-badge--aviso-ERROR");
  const celda = celdaAviso("ERR-3");
  assert.match(celda, /Último intento el 25\/11\/2026 10:02/);
  assert.match(celda, /3 intentos/);
  assert.match(celda, /Pub\/Sub no disponible/);
  assert.match(celda, /Se reintentará el 25\/11\/2026 10:06/);
});

test("ABC-434 demanda sin aviso: indica que aún no está atendida, sin insignia", async () => {
  await montarConAvisos();
  assert.equal(insigniasAviso("SIN-4").length, 0);
  assert.match(celdaAviso("SIN-4"), /Sin aviso: la demanda aún no está atendida/);
});

test("ABC-434 una respuesta antigua sin campo aviso se trata como demanda sin aviso", async () => {
  await montar();
  assert.match(celdaAviso("ORD-1"), /Sin aviso: la demanda aún no está atendida/);
});
