import { Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";
import LoginPage from "../pages/LoginPage.jsx";
import OrdenesPage from "../pages/OrdenesPage.jsx";
import OrdenDetallePage from "../pages/OrdenDetallePage.jsx";
import ConsultaAuditoriaPage from "../pages/ConsultaAuditoriaPage.jsx";
import RecetasPage from "../pages/RecetasPage.jsx";
import MaterialesPage from "../pages/MaterialesPage.jsx";
import RolesPage from "../pages/RolesPage.jsx";
import UsuarioPage from "../pages/UsuarioPage.jsx";
import SolicitudesMaterialPage from "../pages/SolicitudesMaterialPage.jsx";
import IntegracionesPage from "../pages/IntegracionesPage.jsx";
import BoletaDetallePage from "../pages/BoletaDetallePage.jsx";
import BoletasPage from "../pages/BoletasPage.jsx";
import BoletaNuevaPage from "../pages/BoletaNuevaPage.jsx";
import LogisticaPage from "../pages/LogisticaPage.jsx";
import ConsultaBoletasPage from "../pages/ConsultaBoletasPage.jsx";
import TrazabilidadPage from "../pages/TrazabilidadPage.jsx";
import HistorialLogisticoPage from "../pages/HistorialLogisticoPage.jsx";
import HistorialOrdenDetallePage from "../pages/HistorialOrdenDetallePage.jsx";
import HistorialProduccionPage from "../pages/HistorialProduccionPage.jsx";
import ReportesProduccionPage from "../pages/ReportesProduccionPage.jsx";
import ReportesLogisticosPage from "../pages/ReportesLogisticosPage.jsx";
import RutaDetallePage from "../pages/RutaDetallePage.jsx";
import DashboardLogisticaPage from "../pages/DashboardLogisticaPage.jsx";
import DashboardProduccionPage from "../pages/DashboardProduccionPage.jsx";
import DetalleKpiPage from "../pages/DetalleKpiPage.jsx";
import TendenciaKpiPage from "../pages/TendenciaKpiPage.jsx";
import MetasKpiPage from "../pages/MetasKpiPage.jsx";
import { PERMISO_GESTIONAR_METAS } from "../services/metasKpi.js";
import DemandasPage from "../pages/DemandasPage.jsx";
import CumplimientoDemandaPage from "../pages/CumplimientoDemandaPage.jsx";
import { PERMISO_CONSULTAR_DEMANDAS } from "../services/demandasService.js";
import { PERMISO_HISTORIAL_PRODUCCION } from "../services/historialProduccionService.js";
import { PERMISO_CONSULTAR_RUTAS } from "../services/historialLogisticoService.js";
import RecursosLogisticosPage from "../pages/RecursosLogisticosPage.jsx";
import MainLayout from "../layouts/MainLayout.jsx";
import ProtectedRoute from "../components/auth/ProtectedRoute.jsx";
import { useSesion } from "../context/SesionContext.jsx";
import { tienePermiso } from "../services/permisos.js";
import { PERMISO_INTEGRACIONES } from "../services/integracionesService.js";
import { PERMISO_CONSULTAR_BOLETAS, PERMISO_CONSULTAR_SOLICITUDES, PERMISO_GESTIONAR_SOLICITUDES } from "../services/boletasService.js";
import { PERMISO_CONSULTAR_RECURSOS, PERMISO_GESTIONAR_RUTAS } from "../services/logisticaService.js";
import RutasPage from "../pages/RutasPage.jsx";

const privada = (pagina, permisos) => (
  <ProtectedRoute permisos={permisos}>{pagina}</ProtectedRoute>
);

function InicioRedirect() {
  const { usuario } = useSesion();
  const location = useLocation();

  if (!usuario) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (tienePermiso(usuario, "usuarios.gestionar")) {
    return <Navigate to="/usuarios" replace />;
  }

  if (tienePermiso(usuario, PERMISO_GESTIONAR_SOLICITUDES)) {
    return <Navigate to="/logistica/inicio" replace />;
  }

  if (tienePermiso(usuario, "ordenes.consultar")) {
    return <Navigate to="/ordenes" replace />;
  }

  // Logística y roles de solo lectura de boletas (consultar no permite crear ni emitir).
  if (tienePermiso(usuario, PERMISO_CONSULTAR_BOLETAS)) {
    return <Navigate to="/logistica/boletas" replace />;
  }

  if (tienePermiso(usuario, PERMISO_CONSULTAR_SOLICITUDES) || tienePermiso(usuario, PERMISO_GESTIONAR_SOLICITUDES)) {
    return <Navigate to="/logistica/inicio" replace />;
  }

  if (tienePermiso(usuario, "auditoria.consultar")) {
    return <Navigate to="/auditoria" replace />;
  }

  if (tienePermiso(usuario, "roles_permisos.gestionar")) {
    return <Navigate to="/roles" replace />;
  }

  return (
    <section className="ts-page" aria-labelledby="sin-funciones">
      <h1 id="sin-funciones">Sin funciones asignadas</h1>
      <p>Tu rol aún no tiene funciones. Contacta al administrador.</p>
    </section>
  );
}

// Consulta documental orden → lotes → boletas: redirige a la página de trazabilidad con el filtro de la orden.
function TrazabilidadOrdenRedirect() {
  const { id } = useParams();
  return <Navigate to={`/logistica/trazabilidad?ordenId=${encodeURIComponent(id)}`} replace />;
}

function NoEncontrada() {
  const { usuario } = useSesion();

  return (
    <main className="login-page">
      <div className="ts-public" role="alert">
        <h1>Página no encontrada</h1>
        <p>La dirección no existe o fue movida.</p>
        <Link
          className="ts-btn ts-btn-primary"
          to={usuario ? "/" : "/login"}
        >
          Volver
        </Link>
      </div>
    </main>
  );
}

export default function AppRoutes() {
  return (
    <Routes>
      {/* Página pública */}
      <Route path="/login" element={<LoginPage />} />

      {/* Páginas autenticadas */}
      <Route element={<MainLayout><Outlet /></MainLayout>}>
        <Route path="/" element={<InicioRedirect />} />
        <Route path="/kpis/metas" element={privada(<MetasKpiPage />, [PERMISO_GESTIONAR_METAS])} />

        <Route
          path="/ordenes"
          element={privada(<OrdenesPage />, ["ordenes.consultar"])}
        />

        <Route
          path="/demandas"
          element={privada(<DemandasPage />, [PERMISO_CONSULTAR_DEMANDAS])}
        />
        <Route path="/demandas/:id/cumplimiento"
          element={privada(<CumplimientoDemandaPage />, [PERMISO_CONSULTAR_DEMANDAS])} />

        <Route
          path="/ordenes/:id"
          element={privada(<OrdenDetallePage />, ["ordenes.consultar"])}
        />

        {/* Enlace desde el detalle de la orden; ve boletas, así que exige su permiso de consulta. */}
        <Route
          path="/ordenes/:id/trazabilidad"
          element={privada(<TrazabilidadOrdenRedirect />, [PERMISO_CONSULTAR_BOLETAS])}
        />

        <Route
          path="/recetas"
          element={privada(<RecetasPage />, ["recetas.gestionar"])}
        />

        <Route
          path="/materiales"
          element={privada(
            <MaterialesPage />,
            ["materiales.consultar_disponibilidad", "recetas.gestionar"]
          )}
        />

        <Route
          path="/solicitudes-material"
          element={privada(
            <SolicitudesMaterialPage />,
            ["materiales.solicitar", "materiales.consultar_disponibilidad"]
          )}
        />

        <Route
          path="/usuarios"
          element={privada(<UsuarioPage />, ["usuarios.gestionar"])}
        />

        <Route
          path="/roles"
          element={privada(<RolesPage />, ["roles_permisos.gestionar"])}
        />

        <Route
          path="/auditoria"
          element={privada(<ConsultaAuditoriaPage />, ["auditoria.consultar"])}
        />

        {/* ABC-268: solo con integraciones.reintentar; la API vuelve a exigirlo. */}
        <Route
          path="/integraciones"
          element={privada(<IntegracionesPage />, [PERMISO_INTEGRACIONES])}
        />

        {/* Lista de boletas y vista/impresión de una boleta guardada (solo lectura). */}
        <Route
          path="/logistica/boletas"
          element={privada(<BoletasPage />, [PERMISO_CONSULTAR_BOLETAS])}
        />

        <Route
          path="/logistica/boletas/:id"
          element={privada(<BoletaDetallePage />, [PERMISO_CONSULTAR_BOLETAS])}
        />

        <Route
          path="/logistica/boletas/nueva"
          element={privada(<BoletaNuevaPage />, ["logistica.boletas.gestionar"])}
        />
        <Route
          path="/logistica/boletas/local/nueva"
          element={<Navigate to="/logistica/boletas/nueva" replace />}
        />
        <Route
          path="/logistica/boletas/local/:id"
          element={<Navigate to="/logistica/boletas" replace />}
        />
        <Route
          path="/logistica/boletas/consulta"
          element={privada(<ConsultaBoletasPage />, [PERMISO_CONSULTAR_BOLETAS])}
        />
        <Route
          path="/logistica/trazabilidad"
          element={privada(<TrazabilidadPage />, [PERMISO_CONSULTAR_BOLETAS])}
        />
        {/* ABC-353: revisar vehículos y choferes del ERP antes de planificar una ruta. */}
        <Route
          path="/logistica/recursos"
          element={privada(<RecursosLogisticosPage />, [PERMISO_CONSULTAR_RECURSOS])}
        />
        {/* ABC-372: planificar y editar rutas antes del despacho. */}
        <Route
          path="/logistica/planificacion"
          element={privada(<RutasPage />, [PERMISO_GESTIONAR_RUTAS])}
        />
        <Route
          path="/logistica/dashboard"
          element={privada(<DashboardLogisticaPage />, [PERMISO_CONSULTAR_RUTAS])}
        />
        {/* ABC-513: registros detrás de un KPI. */}
        <Route path="/logistica/kpis/:kpi" element={privada(<DetalleKpiPage area="logistica" />, [PERMISO_CONSULTAR_RUTAS])} />
        <Route path="/logistica/kpis/:kpi/tendencia" element={privada(<TendenciaKpiPage area="logistica" />, [PERMISO_CONSULTAR_RUTAS])} />
        <Route path="/produccion/kpis/:kpi/tendencia" element={privada(<TendenciaKpiPage area="produccion" />, ["ordenes.consultar"])} />
        <Route path="/produccion/kpis/:kpi" element={privada(<DetalleKpiPage area="produccion" />, ["ordenes.consultar"])} />
        <Route path="/produccion/dashboard" element={privada(<DashboardProduccionPage />, ["ordenes.consultar"])} />
        <Route
          path="/logistica/rutas/historial"
          element={privada(<HistorialLogisticoPage />, [PERMISO_CONSULTAR_RUTAS])}
        />
        <Route
          path="/logistica/rutas/:id"
          element={privada(<RutaDetallePage />, [PERMISO_CONSULTAR_RUTAS])}
        />
        <Route
          path="/logistica/inicio"
          element={privada(<LogisticaPage />, [PERMISO_CONSULTAR_SOLICITUDES, PERMISO_GESTIONAR_SOLICITUDES])}
        />

        <Route path="/produccion/historial/ordenes/:id" element={privada(<HistorialOrdenDetallePage />, [PERMISO_HISTORIAL_PRODUCCION])} />
        <Route path="/produccion/historial" element={privada(<HistorialProduccionPage />, [PERMISO_HISTORIAL_PRODUCCION])} />
        <Route path="/ordenes/historial" element={<Navigate to="/produccion/historial" replace />} />
        <Route path="/produccion/reportes" element={privada(<ReportesProduccionPage />, ["ordenes.consultar"])} />
        <Route path="/logistica/reportes" element={privada(<ReportesLogisticosPage />, [PERMISO_CONSULTAR_RUTAS])} />
        <Route path="/produccion" element={<Navigate to="/ordenes" replace />} />
        <Route path="/produccion/ordenes" element={<Navigate to="/ordenes" replace />} />
        <Route path="/produccion/demandas" element={<Navigate to="/demandas" replace />} />
        <Route path="/produccion/avances" element={<Navigate to="/ordenes" replace />} />
        <Route path="/logistica" element={<Navigate to="/logistica/inicio" replace />} />
      </Route>

      {/* Página no encontrada */}
      <Route path="*" element={<NoEncontrada />} />
    </Routes>
  );
}
