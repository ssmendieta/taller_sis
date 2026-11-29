import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSesion } from "../context/SesionContext.jsx";
import { tienePermiso } from "../services/permisos.js";
import { obtenerCumplimientoDemanda, PERMISO_CONSULTAR_DEMANDAS } from "../services/demandasService.js";
import PageHeader from "../components/ui/PageHeader.jsx";
import { BadgeEstadoDemanda } from "../components/produccion/demandas/TablaDemandas.jsx";
import { FORMATO_TITULO } from "../constants/marca.js";
import "../styles/dashboard-logistica.css";

const numero = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 4 });
const porcentaje = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 2 });
const fecha = (v) => {
  const [anio, mes, dia] = String(v || "").split("T")[0].split("-");
  return dia && mes && anio ? `${dia}/${mes}/${anio}` : "—";
};
function mensajeError(fallo) {
  if (fallo?.status === 401) return "Tu sesión expiró. Vuelve a ingresar.";
  if (fallo?.status === 403) return "No tienes permiso para consultar el cumplimiento de demandas.";
  if (fallo?.status === 404) return "La demanda no existe o ya no está disponible.";
  return fallo?.message || "No se pudo cargar el cumplimiento de la demanda.";
}

// ABC-450: presenta el contrato de ABC-449 y permite abrir sus órdenes asociadas.
export default function CumplimientoDemandaPage() {
  const { id } = useParams();
  const { usuario } = useSesion();
  const permitido = tienePermiso(usuario, PERMISO_CONSULTAR_DEMANDAS);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const ultima = useRef(0);

  const cargar = useCallback(async () => {
    if (!permitido) return;
    const consulta = ++ultima.current;
    setDatos(null); setCargando(true); setError("");
    try {
      const respuesta = await obtenerCumplimientoDemanda(id);
      if (!Array.isArray(respuesta?.ordenes) || !Number.isFinite(respuesta?.porcentajeCumplido) ||
          !Number.isFinite(respuesta?.cantidadPedida) || !Number.isFinite(respuesta?.cantidadProducida)) {
        throw new Error("El servidor devolvió un cumplimiento inválido.");
      }
      if (consulta === ultima.current) setDatos(respuesta);
    } catch (fallo) {
      if (consulta === ultima.current) setError(mensajeError(fallo));
    } finally {
      if (consulta === ultima.current) setCargando(false);
    }
  }, [id, permitido]);

  useEffect(() => {
    document.title = FORMATO_TITULO("Cumplimiento de demanda");
    cargar();
    return () => { ultima.current += 1; };
  }, [cargar]);

  if (!permitido) return <p className="ts-feedback ts-error" role="alert">No tienes permiso para consultar el cumplimiento de demandas.</p>;

  const unidades = datos?.unidades || [];
  const mezcladas = unidades.length > 1;
  const cantidad = (v) => `${numero.format(v)}${unidades.length === 1 ? ` ${unidades[0]}` : ""}`;

  return (
    <section className="ts-page" aria-label="Cumplimiento de demanda" aria-busy={cargando}>
      <PageHeader titulo={datos ? `Cumplimiento de ${datos.demandaExternaId}` : "Cumplimiento de demanda"}
        descripcion="Cantidades solicitadas y producidas, avance y órdenes asociadas a esta demanda." />
      <Link className="ts-btn ts-btn--sm" to="/demandas">Volver a demandas</Link>
      {cargando && <p className="ts-empty" role="status">Cargando cumplimiento…</p>}
      {error && <div className="ts-feedback ts-error" role="alert">
        <p>{error}</p><button type="button" className="ts-btn" onClick={cargar}>Reintentar</button>
      </div>}
      {datos && <>
        <div className="ts-panel" style={{ padding: 20, marginTop: 16 }}>
          <p>{`Demanda #${datos.demandaId} · ${datos.origen} · Fecha requerida: ${fecha(datos.fechaRequerida)}`}</p>
          <BadgeEstadoDemanda estado={datos.estado} />
          {mezcladas ? <p role="status">Esta demanda tiene productos en distintas unidades. Consulta las cantidades por orden y su unidad en el detalle; no se muestra un total ni un porcentaje que mezcle esas unidades.</p> : <>
          <div className="dash-cifras" aria-live="polite">
            <div className="dash-cifra"><span>Cantidad pedida</span><strong>{cantidad(datos.cantidadPedida)}</strong></div>
            <div className="dash-cifra"><span>Cantidad producida</span><strong>{cantidad(datos.cantidadProducida)}</strong></div>
            <div className="dash-cifra"><span>Cumplimiento</span><strong>{`${porcentaje.format(datos.porcentajeCumplido)}%`}</strong></div>
          </div>
          <progress aria-label="Porcentaje cumplido de la demanda" value={datos.porcentajeCumplido} max="100" style={{ width: "100%" }} />
          </>}
        </div>
        <div className="ts-panel" style={{ padding: 20, marginTop: 16 }}>
          <h2>{`Órdenes asociadas (${datos.ordenes.length})`}</h2>
          {datos.ordenes.length === 0 ? <p className="ts-empty">Esta demanda todavía no tiene órdenes de producción asociadas.</p> :
            <div className="ts-table-wrap"><table className="ts-table">
              <caption>Órdenes que componen el cumplimiento de la demanda</caption>
              <thead><tr><th scope="col">Orden</th><th scope="col">Producto</th><th scope="col">Estado</th>
                <th scope="col">Solicitado</th><th scope="col">Producido</th><th scope="col">Fecha requerida</th></tr></thead>
              <tbody>{datos.ordenes.map((orden) => <tr key={orden.id}>
                <td><Link to={`/ordenes/${orden.id}`}>{orden.codigo}</Link></td>
                <td>{`Producto #${orden.productoId}`}</td><td>{orden.estado}</td>
                <td className="ts-num">{cantidad(orden.cantidadSolicitada)}</td>
                <td className="ts-num">{cantidad(orden.cantidadProducida)}</td><td>{fecha(orden.fechaProgramada)}</td>
              </tr>)}</tbody>
            </table></div>}
          <button type="button" className="ts-btn ts-btn--sm" onClick={cargar}>Actualizar cumplimiento</button>
        </div>
      </>}
    </section>
  );
}
