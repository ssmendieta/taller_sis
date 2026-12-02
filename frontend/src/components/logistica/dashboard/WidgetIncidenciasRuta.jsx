import { Link } from "react-router-dom";
import { formatearKpi } from "../../../services/kpis.js";
import DesgloseIncidencias from "./DesgloseIncidencias.jsx";
const numero = new Intl.NumberFormat("es-BO");

// ABC-487: promedio que calcula el backend sobre rutas; no usa la tasa por paradas ni sus metas.
export default function WidgetIncidenciasRuta({ datos, tasa, porTipo, periodo, cargando }) {
  const consulta = new URLSearchParams({ vista: "promedio" });
  for (const campo of ["desde", "hasta"]) if (periodo[campo]) consulta.set(campo, periodo[campo]);
  const valido = datos?.unidad === "incidencias/ruta" && Number.isInteger(datos.rutas_despachadas)
    && datos.rutas_despachadas >= 0 && Number.isInteger(datos.incidencias) && datos.incidencias >= 0
    && (datos.rutas_despachadas === 0 ? datos.promedio === null : Number.isFinite(datos.promedio));
  const tasaValida = tasa?.unidad === "por 100" && Number.isInteger(tasa.entregas) && tasa.entregas >= 0
    && Number.isInteger(tasa.incidencias) && tasa.incidencias >= 0
    && (tasa.entregas === 0 ? tasa.por_100 === null : Number.isFinite(tasa.por_100));
  return <figure className="dash-grafico" aria-labelledby="incidencias-ruta-titulo" aria-busy={cargando}>
    <figcaption className="dash-grafico-cabecera">
      <h3 id="incidencias-ruta-titulo">Promedio de incidencias por ruta</h3>
      {!cargando && valido && <span className="dash-grafico-total">{formatearKpi(datos.promedio, datos.unidad)}</span>}
    </figcaption>
    {cargando ? <p className="ts-empty" role="status">Cargando incidencias por ruta…</p>
      : !valido ? <p className="ts-empty">El promedio por ruta todavía no está disponible.</p>
      : datos.rutas_despachadas === 0 ? <p className="ts-empty">Sin rutas despachadas en el periodo.</p>
      : <>
        <p className="dash-nota">{`${numero.format(datos.incidencias)} incidencias en ${numero.format(datos.rutas_despachadas)} rutas que salieron.`}</p>
        <p className="dash-nota">Incluye rutas en tránsito y completadas, según su fecha programada.</p>
        {tasaValida ? <div className="dash-cifra">
          <span>Tasa por 100 paradas no anuladas</span>
          <strong>{tasa.por_100 === null ? "Sin paradas para calcular la tasa" : formatearKpi(tasa.por_100, tasa.unidad)}</strong>
          <span>{`${numero.format(tasa.incidencias)} incidencias / ${numero.format(tasa.entregas)} paradas no anuladas × 100`}</span>
        </div> : <p className="ts-empty">La tasa todavía no está disponible.</p>}
        <DesgloseIncidencias datos={porTipo} />
        <Link className="ts-btn ts-btn--sm" to={`/logistica/kpis/INCIDENCIAS_RUTA?${consulta}`}>Ver rutas e incidencias</Link>
      </>}
  </figure>;
}
