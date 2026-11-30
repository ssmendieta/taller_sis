import { StreamableFile } from '@nestjs/common';
import type { DatosExportacionKpis } from '../../dashboard/exportacion-kpis';
import { ExcelExportador } from './excel.exportador';
import { PdfExportador } from './pdf.exportador';
import { archivoKpis, FormatoExportacionKpis, plantillaKpis } from './plantilla-kpis';

// ABC-517: genera el archivo de KPIs con los exportadores de reportes.
export async function exportarKpis(datos: DatosExportacionKpis, formato: FormatoExportacionKpis): Promise<StreamableFile> {
  const plantilla = plantillaKpis(datos);
  const contenido = formato === FormatoExportacionKpis.PDF
    ? await new PdfExportador().generarKpis(plantilla, datos.generadoEn)
    : await new ExcelExportador().generarKpis(plantilla, datos.generadoEn);
  return archivoKpis(datos, formato, contenido);
}
