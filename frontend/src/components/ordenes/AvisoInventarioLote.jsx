import { BadgeAvisoInventario } from "../ui/Badges.jsx";
import { describirAvisoInventario } from "../../services/lotesService.js";
import { formatearFechaHora } from "../../utils/format.js";

const fechaHora = (valor) => {
  const { fecha, hora } = formatearFechaHora(valor);
  return fecha === "—" ? "—" : `${fecha} ${hora}`;
};

// ABC-440: estado del aviso del lote a Inventarios (pendiente, publicado o error) con su fecha.
// Un lote sin aviso (p. ej. registrado antes de ABC-438) lo indica sin insignia.
export default function AvisoInventarioLote({ aviso }) {
  const info = describirAvisoInventario(aviso);
  if (!info) {
    return (
      <span className="ts-aviso-lote">
        <small>Sin aviso a Inventarios</small>
      </span>
    );
  }

  return (
    <span className="ts-aviso-lote">
      <BadgeAvisoInventario estado={info.estado} />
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
