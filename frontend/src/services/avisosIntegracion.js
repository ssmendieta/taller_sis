// ABC-440 y ABC-434: estado de un aviso de integración (evento del outbox) que el backend
// calcula para lotes (a Inventarios) y demandas (a Ventas). null = no hay aviso.

export function crearEstadosAviso(destino) {
  return {
    PENDIENTE: { texto: "Pendiente", icono: "…", descripcion: `Registrado, esperando publicarse a ${destino}` },
    PUBLICADO: { texto: "Publicado", icono: "✓", descripcion: `${destino} ya recibió el aviso` },
    ERROR: { texto: "Error", icono: "!", descripcion: "Falló el envío; se reintentará automáticamente" },
  };
}

export function describirAviso(aviso, estados) {
  const info = aviso && estados[aviso.estado];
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
