import WidgetKpiPeriodo from "../kpis/WidgetKpiPeriodo.jsx";
import { obtenerMermaProduccion } from "../../services/dashboardService.js";
import { formatearKpi } from "../../services/kpis.js";

const numero = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 4 });

// Faltante detectado en ABC-477: mostrar el consumo real y los materiales excluidos.
export default function WidgetMerma() {
  return <WidgetKpiPeriodo id="merma" titulo="Merma del período" kpi="MERMA"
    obtener={obtenerMermaProduccion} campoValor="porcentaje" unidad="%"
    sinDatos="Sin consumo comparable en el período." etiquetaDetalle="Ver materiales" contenidoSinValor>
    {(datos) => <>
      <p className="dash-nota">{`${numero.format(datos.materiales_con_consumo)} grupos de material y unidad con consumo; ${numero.format(datos.materiales_sin_consumo)} sin consumo comparable.`}</p>
      <p className="dash-nota">Pérdida / consumo real × 100. Las unidades compatibles se convierten a su unidad base; con distintas magnitudes se promedian sus porcentajes. Las pérdidas sin consumo comparable se muestran y se excluyen del cálculo.</p>
      {datos.por_material?.length > 0 && <div className="ts-table-wrap">
        <table className="ts-table">
          <caption>Merma por material y unidad</caption>
          <thead><tr><th scope="col">Material</th><th scope="col">Unidad base</th>
            <th scope="col" className="ts-num">Pérdida</th><th scope="col" className="ts-num">Consumo real</th><th scope="col">Merma</th></tr></thead>
          <tbody>{datos.por_material.map(m => <tr key={`${m.material_id}-${m.unidad}`}>
            <th scope="row">{`${m.material_codigo} · ${m.material_nombre}`}</th><td>{m.unidad}</td>
            <td className="ts-num">{numero.format(m.perdida)}</td><td className="ts-num">{numero.format(m.consumo)}</td>
            <td>{m.porcentaje === null ? "Sin consumo (no entra al cálculo)" : formatearKpi(m.porcentaje, "%")}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
  </WidgetKpiPeriodo>;
}
