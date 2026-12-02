import { TIPOS_INCIDENCIA } from "../../../services/logisticaService.js";

const numero = new Intl.NumberFormat("es-BO");

// ABC-533: conserva los ceros del catálogo; una respuesta incompleta no significa cero.
export default function DesgloseIncidencias({ datos, titulo = "Incidencias por tipo" }) {
  const tipos = Object.entries(TIPOS_INCIDENCIA);
  if (!datos || tipos.some(([tipo]) => !Number.isInteger(datos[tipo]) || datos[tipo] < 0)) {
    return <p className="ts-empty">El desglose por tipo todavía no está disponible.</p>;
  }
  return <div className="ts-table-wrap">
    <table className="ts-table">
      <caption>{titulo}</caption>
      <thead><tr><th scope="col">Tipo</th><th scope="col" className="ts-num">Incidencias</th></tr></thead>
      <tbody>{tipos.map(([tipo, nombre]) => <tr key={tipo}>
        <th scope="row">{nombre}</th><td className="ts-num">{numero.format(datos[tipo])}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
