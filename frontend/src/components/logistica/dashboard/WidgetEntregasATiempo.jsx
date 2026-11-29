import { Link } from "react-router-dom";
import { formatearKpi } from "../../../services/kpis.js";

const numero = new Intl.NumberFormat("es-BO");

// ABC-483: consume la puntualidad del mismo periodo que el tablero logístico.
export default function WidgetEntregasATiempo({ puntualidad, periodo, cargando }) {
  const consulta = new URLSearchParams(Object.entries(periodo).filter(([, v]) => v)).toString();
  const disponible = puntualidad?.porcentaje !== null && puntualidad?.porcentaje !== undefined;
  return (
    <figure className="dash-grafico" aria-labelledby="puntualidad-titulo" aria-busy={cargando}>
      <figcaption className="dash-grafico-cabecera">
        <h3 id="puntualidad-titulo">Entregas a tiempo del período</h3>
        {!cargando && <span className="dash-grafico-total" aria-live="polite">{formatearKpi(puntualidad?.porcentaje, "%")}</span>}
      </figcaption>
      {cargando ? <p className="ts-empty" role="status">Cargando puntualidad…</p> : disponible ? <>
        <p className="dash-nota">{`${numero.format(puntualidad.a_tiempo)} de ${numero.format(puntualidad.entregadas)} entregas realizadas llegaron a tiempo.`}</p>
        <p className="dash-nota">Se considera a tiempo la entrega realizada el día programado de la ruta o antes, en hora de Bolivia.</p>
        <Link className="ts-btn ts-btn--sm" to={`/logistica/kpis/ENTREGAS_A_TIEMPO${consulta ? `?${consulta}` : ""}`}>Ver entregas</Link>
      </> : <p className="ts-empty">Sin entregas realizadas con hora real en el período.</p>}
    </figure>
  );
}
