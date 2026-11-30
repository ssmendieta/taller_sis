import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeSemaforo } from "../ui/Badges.jsx";
import { AREAS_KPI, formatearKpi, mensajeErrorKpi, NOMBRES_KPI } from "../../services/kpis.js";
import ComparacionKpi, { etiquetaPeriodo } from "./ComparacionKpi.jsx";
import SelectorPeriodo, { PERIODO_TODO } from "../logistica/dashboard/SelectorPeriodo.jsx";
import "../../styles/dashboard-logistica.css";

// ABC-505: una consulta para el valor, meta, semáforo y comparación del mismo periodo.
export default function TarjetasKpi({ area, periodo: periodoExterno }) {
  const { listar, exportar } = AREAS_KPI[area];
  const [periodoElegido, setPeriodoElegido] = useState(PERIODO_TODO);
  const [comparar, setComparar] = useState(true);
  const periodo = periodoExterno ?? periodoElegido;
  const [kpis, setKpis] = useState(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const ultima = useRef(0);
  const [descargando, setDescargando] = useState("");
  const [errorDescarga, setErrorDescarga] = useState("");

  const cargar = useCallback(async () => {
    const consulta = ++ultima.current;
    setError("");
    setErrorDescarga("");
    setCargando(true);
    setKpis(null);
    try {
      const datos = await listar(periodo);
      if (!Array.isArray(datos?.kpis)) throw new Error("La respuesta de KPIs no es válida.");
      if (consulta === ultima.current) setKpis(datos.kpis);
    } catch (fallo) {
      if (consulta === ultima.current) setError(mensajeErrorKpi(fallo));
    } finally {
      if (consulta === ultima.current) setCargando(false);
    }
  }, [listar, periodo.desde, periodo.hasta]);

  useEffect(() => {
    cargar();
    return () => { ultima.current += 1; };
  }, [cargar]);

  // ABC-517: exporta el mismo periodo que muestran las tarjetas.
  async function descargar(formato) {
    setErrorDescarga("");
    setDescargando(formato);
    try {
      await exportar(periodo, formato);
    } catch (fallo) {
      setErrorDescarga(mensajeErrorKpi(fallo));
    } finally {
      setDescargando("");
    }
  }

  const consulta = new URLSearchParams();
  for (const campo of ["desde", "hasta"]) if (periodo[campo]) consulta.set(campo, periodo[campo]);
  const sufijo = consulta.size ? `?${consulta}` : "";

  return (
    <section className="dash-kpis" aria-label="KPIs y metas" aria-busy={cargando}>
      <h2>{`KPIs y metas (${etiquetaPeriodo(periodo)})`}</h2>
      {periodoExterno === undefined && <SelectorPeriodo periodo={periodo} alCambiar={setPeriodoElegido}
        id={`kpis-${area}`} etiqueta="Periodo de estas tarjetas de KPI" deshabilitado={cargando} />}
      <div className="dash-periodo">
        <label htmlFor={`comparacion-${area}`}>Comparación
          <select id={`comparacion-${area}`} value={comparar ? "anterior" : "ninguna"} onChange={(e) => setComparar(e.target.value === "anterior")}>
            <option value="anterior">Con el periodo anterior</option>
            <option value="ninguna">No mostrar comparación</option>
          </select>
        </label>
      </div>
      <div className="ts-btn-group" role="group" aria-label="Exportar los KPIs del periodo">
        {[["pdf", "PDF"], ["xlsx", "Excel"]].map(([formato, nombre]) => (
          <button key={formato} type="button" className="ts-btn" disabled={cargando || Boolean(descargando) || !kpis?.length}
            onClick={() => descargar(formato)}>
            {descargando === formato ? `Generando ${nombre}…` : `Exportar ${nombre}`}
          </button>
        ))}
      </div>
      {errorDescarga && <p className="ts-feedback ts-error" role="alert">{errorDescarga}</p>}
      <p className="dash-nota">Este periodo se aplica a estas tarjetas y su detalle. Los otros widgets conservan sus propios filtros.</p>
      {comparar && !(periodo.desde && periodo.hasta) && <p className="dash-nota">Selecciona desde y hasta para comparar con el periodo anterior de igual duración.</p>}
      {error && (
        <div className="ts-feedback ts-error" role="alert">
          <p>{error}</p>
          <button type="button" className="ts-btn" onClick={cargar}>Reintentar</button>
        </div>
      )}
      {cargando && <p className="ts-empty">Cargando KPIs…</p>}
      {kpis?.length === 0 && <p className="ts-empty">No hay KPIs configurados.</p>}
      {kpis?.length > 0 && (
        <ul className="dash-kpis-lista">
          {kpis.map((k) => (
            <li key={k.kpi} className="dash-cifra">
              <span>{NOMBRES_KPI[k.kpi] ?? k.kpi}</span>
              <strong>{formatearKpi(k.valor, k.unidad)}</strong>
              <span>{k.meta === null ? "Sin meta" : `Meta: ${formatearKpi(k.meta, k.unidad)}`}</span>
              <BadgeSemaforo color={k.color} />
              {comparar && periodo.desde && periodo.hasta && <ComparacionKpi kpi={k} />}
              <Link to={`/${area}/kpis/${k.kpi}${sufijo}`} aria-label={`Ver detalle de ${NOMBRES_KPI[k.kpi] ?? k.kpi}`}>Ver detalle</Link>
              <Link to={`/${area}/kpis/${k.kpi}/tendencia${periodo.hasta ? `?${new URLSearchParams({ hasta: periodo.hasta })}` : ""}`}>Ver tendencia semanal</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
