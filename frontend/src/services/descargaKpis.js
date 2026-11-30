import { apiConfig } from "./api.js";

const TIPOS_ARCHIVO = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// ABC-517: descarga el archivo de KPIs que genera el servicio de cada área.
export async function descargarKpis(area, periodo, formato) {
  if (!Object.hasOwn(TIPOS_ARCHIVO, formato)) throw new Error("Elige PDF o Excel.");
  const parametros = new URLSearchParams();
  for (const campo of ["desde", "hasta"]) if (periodo?.[campo]) parametros.set(campo, periodo[campo]);
  const token = sessionStorage.getItem("accessToken") || localStorage.getItem("accessToken");
  const consulta = parametros.size ? `?${parametros}` : "";
  const respuesta = await fetch(`${apiConfig.gatewayUrl}/api/${area}/dashboard/kpis/exportacion/${formato}${consulta}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!respuesta.ok) {
    const mensaje = (await respuesta.json().catch(() => null))?.message;
    const error = new Error((Array.isArray(mensaje) ? mensaje.join(". ") : mensaje) || "No se pudieron exportar los KPIs.");
    error.status = respuesta.status;
    throw error;
  }
  const archivo = await respuesta.blob();
  if (archivo.type.split(";")[0] !== TIPOS_ARCHIVO[formato] || !archivo.size) {
    throw new Error("El servidor no devolvió un archivo válido.");
  }
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement("a");
  enlace.href = url;
  const rango = parametros.size ? `${periodo.desde || "inicio"}_a_${periodo.hasta || "hoy"}` : "historial";
  enlace.download = `kpis-${area}_${rango}.${formato}`;
  document.body.append(enlace);
  try { enlace.click(); }
  finally {
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
