import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Boton from "./Boton.jsx";
import { NOMBRES_KPI, formatearKpi } from "../../services/kpis.js";
import {
  UNIDADES_KPI, cargarAvisos, contarAvisosSinLeer, enlaceDetalle, marcarAvisoLeido,
} from "../../services/avisosKpiService.js";
import { formatearFechaHora } from "../../utils/format.js";
import "../../styles/avisos-kpi.css";

const NOMBRES_AREA = { produccion: "Producción", logistica: "Logística" };
const valor = (aviso, campo) => formatearKpi(aviso[campo], UNIDADES_KPI[aviso.kpi] ?? "%");
const claveDe = (aviso) => `${aviso.area}-${aviso.id}`;

// ABC-501: indicador de avisos de KPI en rojo sin leer; la lista se abre en una ventana modal.
export default function AvisosKpi({ usuario, onNavegar }) {
  const [sinLeer, setSinLeer] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const [avisos, setAvisos] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [marcando, setMarcando] = useState(null);
  const boton = useRef(null);
  const modal = useRef(null);

  useEffect(() => {
    contarAvisosSinLeer(usuario).then(setSinLeer).catch(() => setSinLeer(0));
  }, [usuario]);

  // <dialog> con showModal: queda sobre toda la página, retiene el foco y se cierra con Escape.
  useEffect(() => {
    if (abierto && modal.current && !modal.current.open) modal.current.showModal();
  }, [abierto]);

  async function cargar() {
    setCargando(true);
    setError("");
    try {
      const lista = await cargarAvisos(usuario);
      setAvisos(lista);
      setSinLeer(lista.filter((aviso) => !aviso.leido).length);
    } catch (fallo) {
      setError(fallo?.message || "No se pudieron cargar los avisos.");
    } finally {
      setCargando(false);
    }
  }

  function abrir() {
    cargar();
    setAbierto(true);
  }

  function cerrar() {
    modal.current?.close();
    setAbierto(false);
    boton.current?.focus();
  }

  function irAlDetalle() {
    setAbierto(false);
    onNavegar?.();
  }

  async function leer(aviso) {
    const clave = claveDe(aviso);
    if (marcando === clave) return;
    setMarcando(clave);
    setError("");
    try {
      await marcarAvisoLeido(aviso);
      setAvisos((actuales) => actuales.map((a) => (a === aviso ? { ...a, leido: true } : a)));
      setSinLeer((total) => Math.max(total - 1, 0));
    } catch (fallo) {
      setError(fallo?.message || "No se pudo marcar el aviso como leído.");
    } finally {
      setMarcando(null);
    }
  }

  return (
    <div className="avisos-kpi">
      <button type="button" ref={boton} className="avisos-kpi-boton" aria-haspopup="dialog" aria-expanded={abierto}
        onClick={abrir} aria-label={`Avisos de KPI: ${sinLeer} sin leer`}>
        <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />
        </svg>
        <span className="avisos-kpi-texto">Avisos de KPI</span>
        {sinLeer > 0 && <span className="avisos-kpi-contador">{sinLeer}</span>}
      </button>

      {abierto && (
        // El clic en el fondo llega con el propio <dialog> como destino.
        <dialog ref={modal} className="avisos-kpi-modal" aria-labelledby="avisos-kpi-titulo" onClose={cerrar}
          onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
          <header className="avisos-kpi-cabecera">
            <div>
              <h2 id="avisos-kpi-titulo">Avisos de KPI en rojo</h2>
              <p>{sinLeer > 0 ? `${sinLeer} sin leer` : "No tienes avisos pendientes"}</p>
            </div>
            <button type="button" className="avisos-kpi-cerrar" aria-label="Cerrar avisos" onClick={cerrar}>×</button>
          </header>

          <div className="avisos-kpi-cuerpo" aria-busy={cargando}>
            {cargando && <p className="avisos-kpi-estado" role="status">Cargando avisos…</p>}
            {error && (
              <div className="ts-feedback ts-error avisos-kpi-error" role="alert">
                <p>{error}</p>
                <Boton size="sm" onClick={cargar}>Reintentar</Boton>
              </div>
            )}
            {!cargando && !error && avisos.length === 0 && <p className="avisos-kpi-estado">No hay avisos de KPI en rojo.</p>}
            {!cargando && avisos.length > 0 && (
              <ul className="avisos-kpi-lista">
                {avisos.map((aviso) => {
                  const { fecha, hora } = formatearFechaHora(aviso.fecha);
                  return (
                    <li key={claveDe(aviso)} className="avisos-kpi-item" data-leido={aviso.leido || undefined}>
                      <div className="avisos-kpi-meta">
                        <span className="ts-badge ts-badge--PLANIFICADA">{NOMBRES_AREA[aviso.area]}</span>
                        <span className="avisos-kpi-fecha">{fecha} {hora}</span>
                      </div>
                      <h3>{NOMBRES_KPI[aviso.kpi] ?? aviso.kpi}</h3>
                      <dl className="avisos-kpi-cifras">
                        <div><dt>Valor</dt><dd className="avisos-kpi-valor">{valor(aviso, "valor")}</dd></div>
                        <div><dt>Meta</dt><dd>{aviso.meta === null ? "Sin meta" : valor(aviso, "meta")}</dd></div>
                      </dl>
                      <div className="avisos-kpi-acciones">
                        {aviso.leido ? <span className="avisos-kpi-leido">Leído</span> : (
                          <Boton variant="quiet" size="sm" disabled={marcando === claveDe(aviso)} onClick={() => leer(aviso)}>
                            Marcar como leído
                          </Boton>
                        )}
                        <Link className="ts-btn ts-btn-primary ts-btn--sm" to={enlaceDetalle(aviso)} onClick={irAlDetalle}>Ver detalle</Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </dialog>
      )}
    </div>
  );
}
