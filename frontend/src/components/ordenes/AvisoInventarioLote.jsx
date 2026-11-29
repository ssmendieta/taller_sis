import EstadoAviso from "../ui/EstadoAviso.jsx";
import { describirAvisoInventario } from "../../services/lotesService.js";

// ABC-440: estado del aviso del lote a Inventarios (pendiente, publicado o error) con su fecha.
// Un lote sin aviso (p. ej. registrado antes de ABC-438) lo indica sin insignia.
export default function AvisoInventarioLote({ aviso }) {
  return (
    <EstadoAviso
      info={describirAvisoInventario(aviso)}
      destino="Inventarios"
      sinAviso="Sin aviso a Inventarios"
    />
  );
}
