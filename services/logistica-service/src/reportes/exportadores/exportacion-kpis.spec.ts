import { StreamableFile } from '@nestjs/common';
import { Workbook } from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { prepararExportacionKpis } from '../../dashboard/exportacion-kpis';
import { exportarKpis } from './exportacion-kpis.exportador';
import { AVISO_SIN_DATOS, FormatoExportacionKpis } from './plantilla-kpis';

function datosKpis(conDatos: boolean) {
  return prepararExportacionKpis('logistica', {}, [
    { kpi: 'TIEMPO_ATENCION', unidad: 'horas', sentido: 'MENOR_ES_MEJOR', desviacionPct: null,
      valor: conDatos ? 12.5 : null, meta: 8, color: conDatos ? 'ROJO' : null },
    { kpi: 'INCIDENCIAS_RUTA', unidad: 'por 100', sentido: 'MENOR_ES_MEJOR', desviacionPct: null,
      valor: conDatos ? 0 : null, meta: null, color: null },
  ]);
}

async function contenidoDe(archivo: StreamableFile): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const parte of archivo.getStream()) partes.push(Buffer.from(parte));
  return Buffer.concat(partes);
}

describe('ABC-517: exportación de KPIs de Logística', () => {
  it.each([true, false])('el XLSX se abre y muestra datos o aviso (con datos: %s)', async (conDatos) => {
    const archivo = await exportarKpis(datosKpis(conDatos), FormatoExportacionKpis.EXCEL);
    const libro = new Workbook();
    await libro.xlsx.load((await contenidoDe(archivo)) as any);

    expect(libro.worksheets.map((hoja) => hoja.name)).toEqual(['Resumen', 'KPIs']);
    const resumen = JSON.stringify(libro.getWorksheet('Resumen')!.getSheetValues());
    expect(resumen).toContain('Todo el historial');
    expect(resumen.includes(AVISO_SIN_DATOS)).toBe(!conDatos);
    const hoja = libro.getWorksheet('KPIs')!;
    expect(hoja.getCell('C2').value).toBe(conDatos ? 12.5 : 'Sin datos');
    expect(hoja.getCell('C3').value).toBe(conDatos ? 0 : 'Sin datos');
    expect(hoja.getCell('E2').value).toBe(conDatos ? 'Fuera de meta' : 'Sin color');
    expect(hoja.getCell('D3').value).toBe('Sin meta');
  });

  it.each([true, false])('el PDF se abre en una página (con datos: %s)', async (conDatos) => {
    const archivo = await exportarKpis(datosKpis(conDatos), FormatoExportacionKpis.PDF);
    const documento = await PDFDocument.load(await contenidoDe(archivo));
    expect(documento.getPageCount()).toBe(1);
    expect(documento.getTitle()).toBe('KPIs de Logística');
    expect(archivo.getHeaders()).toMatchObject({
      type: 'application/pdf', disposition: 'attachment; filename="kpis-logistica_historial.pdf"',
    });
  });
});
