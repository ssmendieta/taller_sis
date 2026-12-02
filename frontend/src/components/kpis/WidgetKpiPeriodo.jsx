import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import SelectorPeriodo, { periodoUltimosDias } from "../logistica/dashboard/SelectorPeriodo.jsx";
import { formatearKpi, mensajeErrorKpi } from "../../services/kpis.js";
import "../../styles/dashboard-logistica.css";

// ABC-467: consulta del indicador por periodo. El backend conserva la fórmula.
export default function WidgetKpiPeriodo({ id, titulo, kpi, obtener, campoValor, unidad, sinDatos,
  etiquetaDetalle = "Ver órdenes", contenidoSinValor = false, children }) {
  const [periodo, setPeriodo] = useState(() => periodoUltimosDias(30));
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const ultima = useRef(0);

  const cargar = useCallback(async (filtro) => {
    const consulta = ++ultima.current;
    setCargando(true);
    setDatos(null);
    setError("");
    try {
      const respuesta = await obtener(filtro);
      if (!respuesta || !(campoValor in respuesta) ||
          (respuesta[campoValor] !== null && !Number.isFinite(respuesta[campoValor]))) {
        throw new Error("El servidor devolvió un indicador inválido.");
      }
      if (consulta === ultima.current) setDatos(respuesta);
    } catch (fallo) {
      if (consulta === ultima.current) setError(mensajeErrorKpi(fallo));
    } finally {
      if (consulta === ultima.current) setCargando(false);
    }
  }, [obtener, campoValor]);

  useEffect(() => {
    cargar(periodo);
    return () => { ultima.current += 1; };
  }, [cargar, periodo]);

  const consulta = new URLSearchParams(Object.entries(periodo).filter(([, v]) => v)).toString();
  const vacio = datos?.[campoValor] === null;

  return (
    <section className="dash-logistica" aria-label={titulo} aria-busy={cargando}>
      <SelectorPeriodo id={id} etiqueta={`Período de ${titulo.toLowerCase()}`} periodo={periodo}
        alCambiar={setPeriodo} deshabilitado={cargando} />
      <figure className="dash-grafico" aria-labelledby={`${id}-titulo`}>
        <figcaption className="dash-grafico-cabecera">
          <h3 id={`${id}-titulo`}>{titulo}</h3>
          {datos && <span className="dash-grafico-total" aria-live="polite">{formatearKpi(datos[campoValor], unidad)}</span>}
        </figcaption>
        {cargando && <p className="ts-empty" role="status">Cargando {titulo.toLowerCase()}…</p>}
        {error && <div className="ts-feedback ts-error" role="alert">
          <p>{error}</p>
          <button type="button" className="ts-btn" onClick={() => cargar(periodo)}>Reintentar</button>
        </div>}
        {datos && vacio && <p className="ts-empty">{sinDatos}</p>}
        {datos && (!vacio || contenidoSinValor) && children(datos)}
        {datos && (!vacio || contenidoSinValor) && <div className="ts-btn-group">
          <Link className="ts-btn ts-btn--sm" to={`/produccion/kpis/${kpi}${consulta ? `?${consulta}` : ""}`}>{etiquetaDetalle}</Link>
        </div>}
      </figure>
    </section>
  );
}
