import { StreamableFile } from '@nestjs/common';
import type { DatosExportacionKpis } from '../../dashboard/exportacion-kpis';
import { SeccionReporte } from './datos-exportacion';
import { generarExcel } from './excel.exportador';
import { generarPdf } from './pdf.exportador';
import { archivoKpis, FormatoExportacionKpis, plantillaKpis, textoCelda } from './plantilla-kpis';

// ABC-517: adapta la plantilla de KPIs a las secciones de los exportadores de reportes.
export async function exportarKpis(datos: DatosExportacionKpis, formato: FormatoExportacionKpis): Promise<StreamableFile> {
  const esPdf = formato === FormatoExportacionKpis.PDF;
  const { titulo, informacion, columnas, filas } = plantillaKpis(datos);
  const secciones: SeccionReporte[] = [
    { titulo: 'Resumen', columnas: [{ titulo: 'Dato', peso: 3 }, { titulo: 'Detalle', peso: 7 }], filas: informacion },
    // Excel conserva los números; el PDF los escribe redondeados como el tablero.
    { titulo: 'KPIs', columnas, filas: esPdf ? filas.map((fila) => fila.map(textoCelda)) : filas },
  ];
  const contenido = await (esPdf
    ? generarPdf(secciones, datos.generadoEn, titulo)
    : generarExcel(secciones, datos.generadoEn));
  return archivoKpis(datos, formato, contenido);
}
