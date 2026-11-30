import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import PageHeader from "../components/ui/PageHeader.jsx";
import GraficoTendenciaKpi from "../components/kpis/GraficoTendenciaKpi.jsx";
import { AREAS_KPI, NOMBRES_KPI, mensajeErrorKpi } from "../services/kpis.js";
import { FORMATO_TITULO } from "../constants/marca.js";
import "../styles/dashboard-logistica.css";

function FiltroTendencia({ semanas, hasta, aplicar, cargando }) {
  const [cantidad, setCantidad] = useState(String(semanas));
  const [referencia, setReferencia] = useState(hasta);
  const [error, setError] = useState("");
  function enviar(e) {
    e.preventDefault();
    if (!/^\d+$/.test(cantidad) || Number(cantidad) < 1 || Number(cantidad) > 52) {
      setError("Elige entre 1 y 52 semanas."); return;
    }
    setError(""); aplicar({ semanas: String(Number(cantidad)), ...(referencia ? { hasta: referencia } : {}) });
  }
  return <form className="dash-periodo" onSubmit={enviar} aria-label="Periodo de la tendencia">
    <label htmlFor="tendencia-semanas">Cantidad de semanas
      <input id="tendencia-semanas" type="number" min="1" max="52" step="1" required value={cantidad} onChange={e => setCantidad(e.target.value)} />
    </label>
    <label htmlFor="tendencia-hasta">Semana que contiene la fecha
      <input id="tendencia-hasta" type="date" value={referencia} onChange={e => setReferencia(e.target.value)} />
    </label>
    <button type="submit" className="ts-btn ts-btn--sm" disabled={cargando}>Aplicar</button>
    {error && <p className="ts-modal-error" role="alert">{error}</p>}
  </form>;
}

function validarSerie(s, kpi, semanas) {
  if (s?.kpi !== kpi || s.semanas !== Number(semanas) || !Number.isInteger(s.semanas) || s.semanas < 1 || s.semanas > 52
    || typeof s.unidad !== "string" || !Array.isArray(s.puntos) || s.puntos.length !== s.semanas
    || s.puntos.some((p, i) => !p || !/^\d{4}-W\d{2}$/.test(p.semana) || !/^\d{4}-\d{2}-\d{2}$/.test(p.desde)
      || !/^\d{4}-\d{2}-\d{2}$/.test(p.hasta) || p.desde > p.hasta
      || (p.valor !== null && !Number.isFinite(p.valor)) || (i > 0 && s.puntos[i - 1].hasta >= p.desde))) {
    throw new Error("La respuesta de la tendencia no es válida.");
  }
  return s;
}

// ABC-509: el KPI, número de semanas y referencia viven en la dirección.
export default function TendenciaKpiPage({ area }) {
  const { kpi } = useParams();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const semanas = params.get("semanas") ?? "8";
  const hasta = params.get("hasta") ?? "";
  const { serie, metas, tablero, kpis } = AREAS_KPI[area];
  const nombre = NOMBRES_KPI[kpi] ?? kpi;
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const [noExiste, setNoExiste] = useState(false);
  const ultima = useRef(0);
  const cargar = useCallback(async () => {
    const consulta = ++ultima.current;
    setDatos(null); setError(""); setNoExiste(false); setCargando(true);
    try {
      if (!kpis.includes(kpi)) { setNoExiste(true); return; }
      if (!/^\d+$/.test(semanas) || Number(semanas) < 1 || Number(semanas) > 52) throw new Error("Elige entre 1 y 52 semanas.");
      const [respuesta, configuraciones] = await Promise.all([serie(kpi, { semanas, hasta }), metas()]);
      validarSerie(respuesta, kpi, semanas);
      if (!Array.isArray(configuraciones)) throw new Error("No se pudo leer la configuración de metas.");
      const configuracion = configuraciones.find(m => m.kpi === kpi);
      if (consulta === ultima.current) setDatos({ serie: respuesta, meta: configuracion?.meta ?? null, sentido: configuracion?.sentido });
    } catch (e) {
      if (consulta === ultima.current) {
        if (e?.status === 404) setNoExiste(true);
        else setError(mensajeErrorKpi(e));
      }
    } finally { if (consulta === ultima.current) setCargando(false); }
  }, [kpi, semanas, hasta, serie, metas, kpis]);
  useEffect(() => {
    document.title = FORMATO_TITULO(`Tendencia: ${nombre}`);
    cargar();
    return () => { ultima.current += 1; };
  }, [cargar, nombre]);
  if (noExiste) return <section className="ts-page" aria-label="KPI no encontrado">
    <Link to={tablero}>← Volver al tablero</Link><PageHeader titulo="KPI no encontrado" />
    <p role="alert">{`El KPI "${kpi}" no existe en esta área.`}</p>
  </section>;
  return <section className="ts-page dash-detalle" aria-label={`Tendencia de ${nombre}`} aria-busy={cargando}>
    <Link to={tablero}>← Volver al tablero</Link>
    <PageHeader titulo={`Tendencia: ${nombre}`} descripcion="Evolución por semanas calendario de lunes a domingo. La semana actual puede estar incompleta." />
    <div className="dash-periodo"><label htmlFor="tendencia-kpi">Indicador
      <select id="tendencia-kpi" value={kpi} onChange={e => navegar(`/${area}/kpis/${e.target.value}/tendencia${params.size ? `?${params}` : ""}`)}>
        {kpis.map(k => <option key={k} value={k}>{NOMBRES_KPI[k]}</option>)}
      </select>
    </label></div>
    <FiltroTendencia key={`${semanas}|${hasta}`} semanas={semanas} hasta={hasta} aplicar={setParams} cargando={cargando} />
    {cargando && <p className="ts-empty">Cargando tendencia…</p>}
    {error && <div className="ts-feedback ts-error" role="alert"><p>{error}</p><button type="button" className="ts-btn" onClick={cargar}>Reintentar</button></div>}
    {datos && kpi === "INCIDENCIAS_RUTA" && datos.serie.unidad === "por 100" && <p className="dash-nota">La tasa cuenta incidencias por cada 100 paradas no anuladas de las rutas que salieron.</p>}
    {datos && <GraficoTendenciaKpi serie={datos.serie} meta={datos.meta} sentido={datos.sentido} nombre={nombre} area={area} />}
  </section>;
}
