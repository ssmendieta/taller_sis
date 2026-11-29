import { formatearKpi } from "../../services/kpis.js";

const signo = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const fecha = (valor) => valor?.slice(0, 10).split("-").reverse().join("/");
export const etiquetaPeriodo = (p) => p?.desde && p?.hasta ? `${fecha(p.desde)} al ${fecha(p.hasta)}`
  : p?.desde ? `desde ${fecha(p.desde)}` : p?.hasta ? `hasta ${fecha(p.hasta)}` : "todo el historial";
const estados = { MEJORA: "Mejora", EMPEORA: "Empeora", SIN_CAMBIO: "Sin cambio" };

// ABC-505: se presentan los resultados de ABC-504; no se recalculan fórmulas ni sentidos.
export default function ComparacionKpi({ kpi }) {
  const c = kpi.comparacion;
  const comparable = Number.isFinite(kpi.valor) && Number.isFinite(c?.valorAnterior)
    && Number.isFinite(c?.variacionAbsoluta) && Boolean(estados[c?.tendencia]);
  const cambio = comparable ? `${signo.format(c.variacionAbsoluta)} ${kpi.unidad === "%" ? "puntos porcentuales" : kpi.unidad ?? ""}`.trim() : "";
  return (
    <div className="dash-comparacion" aria-label="Comparación con el periodo anterior">
      {c?.periodoAnterior && <span>{`Anterior: ${etiquetaPeriodo(c.periodoAnterior)}`}</span>}
      {c && <span>{`Valor anterior: ${formatearKpi(Number.isFinite(c.valorAnterior) ? c.valorAnterior : null, kpi.unidad)}`}</span>}
      {comparable ? <>
        <span className={`dash-variacion dash-variacion--${c.tendencia}`}>
          <span aria-hidden="true">{c.variacionAbsoluta > 0 ? "↑ " : c.variacionAbsoluta < 0 ? "↓ " : "→ "}</span>{estados[c.tendencia]}
        </span>
        <span>{`Variación: ${cambio}`}</span>
        <span>{Number.isFinite(c.variacionPorcentual)
          ? `Cambio relativo: ${signo.format(c.variacionPorcentual)}%`
          : c.valorAnterior === 0 ? "Cambio relativo no calculable: valor anterior igual a 0." : "Cambio relativo no disponible."}</span>
      </> : <span>Sin comparación.</span>}
    </div>
  );
}
