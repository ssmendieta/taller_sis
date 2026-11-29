import { BadgeAviso } from "./Badges.jsx";
import { formatearFechaHora } from "../../utils/format.js";

const fechaHora = (valor) => {
  const { fecha, hora } = formatearFechaHora(valor);
  return fecha === "—" ? "—" : `${fecha} ${hora}`;
};

// ABC-440 y ABC-434: estado de un aviso de integración (pendiente, publicado o error) con su
// fecha. `info` viene de describirAviso*; sin aviso se muestra `sinAviso`, sin insignia.
export default function EstadoAviso({ info, destino, sinAviso }) {
  if (!info) {
    return (
      <span className="ts-aviso-lote">
        <small>{sinAviso}</small>
      </span>
    );
  }

  return (
    <span className="ts-aviso-lote">
      <BadgeAviso estado={info.estado} destino={destino} />
      {info.estado === "PUBLICADO" && <small>{`Publicado el ${fechaHora(info.fecha)}`}</small>}
      {info.estado === "PENDIENTE" && <small>{`Registrado el ${fechaHora(info.fecha)}`}</small>}
      {info.estado === "ERROR" && (
        <>
          <small>{`Último intento el ${fechaHora(info.fecha)} (${info.intentos} ${info.intentos === 1 ? "intento" : "intentos"})`}</small>
          <small className="ts-aviso-error">{info.error}</small>
          {info.proximoIntento && <small>{`Se reintentará el ${fechaHora(info.proximoIntento)}`}</small>}
        </>
      )}
    </span>
  );
}
