import { apiConfig } from "./api.js";

function encabezados(extra = {}) {
  const token =
    sessionStorage.getItem("accessToken") ||
    localStorage.getItem("accessToken");

  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

// Conserva el código HTTP: la pantalla distingue 409 (código repetido o exceso).
async function exigirOk(response, mensaje) {
  if (!response.ok) {
    const datos = await response.json().catch(() => null);
    const detalle = datos?.message;
    const error = new Error(
      (Array.isArray(detalle) ? detalle.join(". ") : detalle) || mensaje
    );
    error.status = response.status;
    throw error;
  }
  return response;
}

export const MAX_CODIGO_LOTE = 80;

const BASE = `${apiConfig.gatewayUrl}/api/produccion/lotes`;

// ABC-294: la consulta usa el código de la orden, como la de Logística.
export async function listarLotesOrden(ordenCodigo) {
  const response = await fetch(`${BASE}/orden/${encodeURIComponent(ordenCodigo)}`, {
    headers: encabezados(),
  });

  await exigirOk(response, "No se pudieron cargar los lotes de la orden.");
  return response.json();
}

// Responsable y fecha los fija el servidor; el backend valida código único
// y que la cantidad no supere los conformes sin asignar.
export async function crearLote({ ordenId, codigo, cantidad }) {
  const response = await fetch(BASE, {
    method: "POST",
    headers: encabezados({ "Content-Type": "application/json" }),
    body: JSON.stringify({ ordenId, codigo, cantidad }),
  });

  await exigirOk(response, "No se pudo crear el lote.");
  return response.json();
}

// ABC-440: estado del aviso a Inventarios (ProductoTerminadoIngresado.v1) de cada lote.
// El backend lo calcula desde el outbox; null = el lote no tiene aviso.
export const ESTADOS_AVISO_INVENTARIO = {
  PENDIENTE: { texto: "Pendiente", icono: "…", descripcion: "Registrado, esperando publicarse a Inventarios" },
  PUBLICADO: { texto: "Publicado", icono: "✓", descripcion: "Inventarios ya recibió el aviso" },
  ERROR: { texto: "Error", icono: "!", descripcion: "Falló el envío; se reintentará automáticamente" },
};

export function describirAvisoInventario(aviso) {
  const info = aviso && ESTADOS_AVISO_INVENTARIO[aviso.estado];
  if (!info) return null;
  return {
    estado: aviso.estado,
    ...info,
    fecha: aviso.fecha ?? null,
    intentos: Number(aviso.intentos ?? 0),
    error: aviso.estado === "ERROR" ? aviso.error || "Error desconocido" : null,
    proximoIntento: aviso.estado === "ERROR" ? aviso.proximoIntento ?? null : null,
  };
}
