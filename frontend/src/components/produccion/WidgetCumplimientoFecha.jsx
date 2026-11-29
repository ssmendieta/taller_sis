import WidgetKpiPeriodo from "../kpis/WidgetKpiPeriodo.jsx";
import { obtenerCumplimientoFechaProduccion } from "../../services/dashboardService.js";

const numero = new Intl.NumberFormat("es-BO");

export default function WidgetCumplimientoFecha() {
  return <WidgetKpiPeriodo id="cumplimiento-fecha" titulo="Cumplimiento de fecha del período" kpi="CUMPLIMIENTO_FECHA"
    obtener={obtenerCumplimientoFechaProduccion} campoValor="porcentaje" unidad="%"
    sinDatos="Sin órdenes finalizadas con fecha requerida en el período.">
    {(datos) => <p className="dash-nota">
      {`${numero.format(datos.a_tiempo)} de ${numero.format(datos.total_finalizadas)} órdenes finalizadas terminaron en o antes de su fecha requerida. El período corresponde a su finalización.`}
    </p>}
  </WidgetKpiPeriodo>;
}
