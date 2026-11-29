import WidgetKpiPeriodo from "../kpis/WidgetKpiPeriodo.jsx";
import { obtenerTiempoCicloProduccion } from "../../services/dashboardService.js";

const numero = new Intl.NumberFormat("es-BO");

export default function WidgetTiempoCiclo() {
  return <WidgetKpiPeriodo id="tiempo-ciclo" titulo="Tiempo de ciclo del período" kpi="TIEMPO_CICLO"
    obtener={obtenerTiempoCicloProduccion} campoValor="promedio_horas" unidad="horas"
    sinDatos="Sin órdenes finalizadas con inicio y fin válidos en el período.">
    {(datos) => <p className="dash-nota">
      {`Promedio de inicio a fin de producción, calculado sobre ${numero.format(datos.ordenes_evaluadas)} órdenes finalizadas. El período corresponde a su finalización.`}
    </p>}
  </WidgetKpiPeriodo>;
}
