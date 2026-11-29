import EstadoAviso from "../../ui/EstadoAviso.jsx";
import { describirAvisoVentas } from "../../../services/demandasService.js";

// ABC-434: estado del aviso a Ventas (DemandaAtendida.v1) con su fecha. El aviso se registra
// cuando la demanda queda atendida; antes de eso no hay aviso.
export default function AvisoVentasDemanda({ aviso }) {
  return (
    <EstadoAviso
      info={describirAvisoVentas(aviso)}
      destino="Ventas"
      sinAviso="Sin aviso: la demanda aún no está atendida"
    />
  );
}
