import { formatearFechaHora } from "../../../utils/format.js";

export const ESTADOS_ENTREGA = {
  PENDIENTE: { texto: "Pendiente", clase: "ts-badge--PENDIENTE" },
  ENTREGADA: { texto: "Entregada", clase: "ts-badge--FINALIZADA" },
  ANULADA: { texto: "Anulada", clase: "ts-badge--CANCELADA" },
};

export function fechaHora(valor) {
  const { fecha, hora } = formatearFechaHora(valor);
  return `${fecha} ${hora}`;
}

// ABC-377: estado de entrega de una parada con fecha, autor y observación.
export default function EstadoEntregaParada({ parada }) {
  const info = ESTADOS_ENTREGA[parada.estadoEntrega] ?? { texto: parada.estadoEntrega ?? "—", clase: "" };
  const entregada = parada.estadoEntrega === "ENTREGADA";
  const minutos = parada.diferenciaMinutos;
  const diferencia = minutos > 0 ? `${minutos} min de retraso`
    : minutos < 0 ? `${Math.abs(minutos)} min de anticipación` : "A tiempo (0 min)";
  return (
    <div className="despacho-entrega">
      <span className={`ts-badge ${info.clase}`}>{info.texto}</span>
      {entregada ? <>
        <span className="despacho-detalle">{parada.entregadaEn
          ? `Hora real: ${fechaHora(parada.entregadaEn)}${parada.entregaUsuarioId ? ` · usuario #${parada.entregaUsuarioId}` : ""}`
          : "Hora real no registrada"}</span>
        {typeof minutos === "number" && Number.isFinite(minutos) && <span className="despacho-detalle">{diferencia}</span>}
        {parada.motivoRetraso && <span className="despacho-detalle">Motivo: {parada.motivoRetraso}</span>}
      </> : parada.entregaActualizadaEn && (
        <span className="despacho-detalle">
          Actualizada: {fechaHora(parada.entregaActualizadaEn)}{parada.entregaUsuarioId ? ` · usuario #${parada.entregaUsuarioId}` : ""}
        </span>
      )}
      {parada.entregaObservacion && <span className="despacho-detalle">“{parada.entregaObservacion}”</span>}
    </div>
  );
}
