import { useId } from "react";
import { Link } from "react-router-dom";
import { formatearKpi } from "../../services/kpis.js";
import { etiquetaPeriodo } from "./ComparacionKpi.jsx";

const formato = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 2 });

// ABC-529: fuera de meta = peor que la meta según el sentido del KPI; igualarla cumple.
const FUERA_DE_META = {
  MAYOR_ES_MEJOR: (valor, meta) => valor < meta,
  MENOR_ES_MEJOR: (valor, meta) => valor > meta,
};

// ABC-509: SVG sin librería adicional. Los null cortan la línea, no se interpolan.
export default function GraficoTendenciaKpi({ serie, meta, sentido, nombre, area }) {
  const id = useId();
  const { puntos, unidad } = serie;
  const valores = puntos.map(p => p.valor).filter(Number.isFinite);
  const objetivo = Number.isFinite(meta) ? meta : null;
  const incumple = objetivo === null ? undefined : FUERA_DE_META[sentido];
  const fueraDeMeta = valor => Boolean(incumple) && Number.isFinite(valor) && incumple(valor, objetivo);
  const maximo = Math.max(1, ...valores, objetivo ?? 0);
  const minimo = Math.min(0, ...valores, objetivo ?? 0);
  const techo = maximo + (maximo - minimo) * .08;
  const x = i => puntos.length === 1 ? 390 : 75 + i * 630 / (puntos.length - 1);
  const y = v => 220 - (v - minimo) * 185 / (techo - minimo);
  const grupos = [];
  let actual = [];
  puntos.forEach((p, i) => {
    if (Number.isFinite(p.valor)) actual.push(`${actual.length ? "L" : "M"}${x(i)},${y(p.valor)}`);
    else if (actual.length) { grupos.push(actual.join(" ")); actual = []; }
  });
  if (actual.length) grupos.push(actual.join(" "));
  return <section className="dash-tendencia-grafico" aria-label={`Evolución semanal de ${nombre}`}>
    {valores.length === 0 && <p className="ts-empty">Sin datos para este KPI en las semanas consultadas.</p>}
    {puntos.length > 0 && <svg viewBox="0 0 780 275" role="img" aria-labelledby={`${id}-titulo ${id}-descripcion`}>
      <title id={`${id}-titulo`}>{`Tendencia semanal: ${nombre}`}</title>
      <desc id={`${id}-descripcion`}>La línea continua une semanas consecutivas con datos; los huecos representan semanas sin datos. La línea discontinua representa la meta actual cuando está configurada.{incumple ? " Los puntos rojos y más grandes son semanas fuera de la meta actual; la tabla también lo indica con texto." : ""} Los valores y enlaces están en la tabla.</desc>
      {[0, 1, 2, 3, 4].map(i => { const valor = minimo + (techo - minimo) * i / 4; return <g key={i}>
        <line x1="75" x2="705" y1={y(valor)} y2={y(valor)} className="dash-tendencia-rejilla" />
        <text x="65" y={y(valor) + 4} textAnchor="end">{formato.format(valor)}</text>
      </g>; })}
      <text x="75" y="18">{unidad}</text>
      {objetivo !== null && <g className="dash-tendencia-meta" aria-label={`Meta actual: ${formatearKpi(objetivo, unidad)}`}>
        <line x1="75" x2="705" y1={y(objetivo)} y2={y(objetivo)} strokeDasharray="6 5" />
      </g>}
      {grupos.map((d, i) => <path key={i} d={d} className="dash-tendencia-linea" fill="none" />)}
      {puntos.map((p, i) => <g key={p.semana}>
        {Number.isFinite(p.valor) && <circle cx={x(i)} cy={y(p.valor)} r={fueraDeMeta(p.valor) ? 6 : 4}
          className={`dash-tendencia-punto${fueraDeMeta(p.valor) ? " dash-tendencia-punto--fuera" : ""}`}>
          <title>{`${p.semana}: ${formatearKpi(p.valor, unidad)}${fueraDeMeta(p.valor) ? " (fuera de meta)" : ""}`}</title>
        </circle>}
        {(i % Math.ceil(puntos.length / 8) === 0 || i === puntos.length - 1) && <text x={x(i)} y="245" textAnchor="middle">{p.semana}</text>}
      </g>)}
    </svg>}
    <p className="dash-nota">Línea continua: valor semanal. {objetivo !== null ? `Línea discontinua: meta actual de ${formatearKpi(objetivo, unidad)}; no representa metas históricas.` : "Sin meta configurada: no se dibuja una línea objetivo."}{incumple ? ` Punto rojo: semana fuera de la meta actual (${sentido === "MAYOR_ES_MEJOR" ? "por debajo" : "por encima"} de ella).` : ""}</p>
    <div className="ts-table-wrap"><table className="ts-table dash-tabla">
      <caption>{`Valores semanales de ${nombre}`}</caption>
      <thead><tr><th scope="col">Semana</th><th scope="col">Periodo</th><th scope="col">Valor</th>{incumple && <th scope="col">Meta actual</th>}<th scope="col">Registros</th></tr></thead>
      <tbody>{puntos.map(p => <tr key={p.semana}>
        <th scope="row">{p.semana}</th><td>{etiquetaPeriodo(p)}</td><td>{formatearKpi(p.valor, unidad)}</td>
        {incumple && <td>{p.valor === null ? "—" : fueraDeMeta(p.valor) ? <span className="dash-tendencia-fuera">Fuera de meta</span> : "En meta"}</td>}
        <td><Link to={`/${area}/kpis/${serie.kpi}?${new URLSearchParams({ desde: p.desde, hasta: p.hasta })}`}>{`Ver detalle de ${p.semana}`}</Link></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
