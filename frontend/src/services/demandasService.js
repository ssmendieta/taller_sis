import { apiConfig } from "./api.js";
import { crearEstadosAviso, describirAviso } from "./avisosIntegracion.js";

export const PERMISO_CONSULTAR_DEMANDAS = "ordenes.consultar";

export const ORIGENES_DEMANDA = ["VENTAS", "FACTURACION"];

export const ESTADOS_DEMANDA = {
  RECIBIDA: { texto: "Recibida", clase: "ts-badge--PLANIFICADA" },
  CONFIRMADA: { texto: "Confirmada", clase: "ts-badge--FINALIZADA" },
};

function encabezados() {
  const token =
    sessionStorage.getItem("accessToken") ||
    localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function leer(response, mensajeDefault) {
  if (!response.ok) {
    const datos = await response.json().catch(() => null);
    const detalle = datos?.message;
    const error = new Error((Array.isArray(detalle) ? detalle.join(". ") : detalle) || mensajeDefault);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const BASE = `${apiConfig.gatewayUrl}/api/produccion`;

export async function listarDemandas({ origen, estado, page = 1, limit = 10 } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (origen) params.set("origen", origen);
  if (estado) params.set("estado", estado);
  const response = await fetch(`${BASE}/demandas?${params}`, { headers: encabezados() });
  return leer(response, "No se pudieron cargar las demandas.");
}

// ABC-366: el estado se decide en el servidor para impedir que una demanda RECIBIDA
// sea tratada como planificable por manipulación de parámetros en el cliente.
export async function listarDemandasPlanificables({ origen, page = 1, limit = 10 } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (origen) params.set("origen", origen);
  const response = await fetch(`${BASE}/demandas/planificables?${params}`, {
    headers: encabezados(),
  });
  return leer(response, "No se pudieron cargar las demandas planificables.");
}

// ABC-450: consulta el cumplimiento de una demanda; no crea ni modifica órdenes.
export async function obtenerCumplimientoDemanda(id) {
  const response = await fetch(`${BASE}/demandas/${encodeURIComponent(id)}/cumplimiento`, { headers: encabezados() });
  return leer(response, "No se pudo cargar el cumplimiento de la demanda.");
}

// ABC-434: estado del aviso a Ventas (DemandaAtendida.v1) de cada demanda, que llega en
// listarDemandas y listarDemandasPlanificables. null = la demanda aún no está atendida.
export const ESTADOS_AVISO_VENTAS = crearEstadosAviso("Ventas");

export function describirAvisoVentas(aviso) {
  return describirAviso(aviso, ESTADOS_AVISO_VENTAS);
}
