import * as ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { ReporteProduccionDto } from '../dto/reporte-produccion.dto';
import { ExcelExportador } from './excel.exportador';
import { exportarKpis } from './exportacion-kpis.exportador';
import { PdfExportador } from './pdf.exportador';
import { AVISO_SIN_DATOS, FormatoExportacionKpis, plantillaKpis } from './plantilla-kpis';
import { prepararExportacionKpis } from '../../dashboard/exportacion-kpis';

function reporte(cantidadOrdenes = 1): ReporteProduccionDto {
  const cantidad = (valor: number) => valor.toFixed(4);
  const ordenes = Array.from({ length: cantidadOrdenes }, (_, indice) => ({
    ordenId: indice + 1,
    codigo: `ORD-${String(indice + 1).padStart(4, '0')}`,
    fechaProgramada: '2026-11-07',
    producto: { recetaId: 3, codigo: 'PAN-01', nombre: 'Pan integral', unidad: 'kg' },
    fuente: 'REGISTROS' as const,
    cierre: null,
    cantidades: {
      solicitada: '10.0000', producida: '8.0000', conforme: '6.0000', defectuosa: '2.0000',
      reprocesada: '1.0000', recuperada: '0.8000', descartada: '0.2000',
    },
    consumos: [{ materialId: '12', unidad: 'kg', cantidad: '3.0000' }],
    perdidas: [{ materialId: '12', unidad: 'kg', cantidad: '0.5000' }],
  }));
  return {
    filtros: { fechaDesde: '2026-11-01', fechaHasta: '2026-11-07', producto: 'pan', campoFecha: 'fecha_programada' },
    ordenes,
    totales: {
      ordenes: cantidadOrdenes,
      productos: [{ producto: ordenes[0]?.producto ?? { recetaId: 3, codigo: 'PAN-01', nombre: 'Pan integral', unidad: 'kg' },
        cantidades: { solicitada: cantidad(cantidadOrdenes * 10), producida: cantidad(cantidadOrdenes * 8),
          conforme: cantidad(cantidadOrdenes * 6), defectuosa: cantidad(cantidadOrdenes * 2),
          reprocesada: cantidad(cantidadOrdenes), recuperada: cantidad(cantidadOrdenes * 0.8),
          descartada: cantidad(cantidadOrdenes * 0.2) } }],
      consumos: [{ materialId: '12', unidad: 'kg', cantidad: cantidad(cantidadOrdenes * 3) }],
      perdidas: [{ materialId: '12', unidad: 'kg', cantidad: cantidad(cantidadOrdenes * 0.5) }],
    },
  };
}

describe('ABC-338: exportadores reales', () => {
  it('crea un XLSX que se abre y conserva filtros, unidades, detalle y totales', async () => {
    const contenido = await new ExcelExportador().generar(reporte());
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(contenido as any);

    expect(libro.worksheets.map((hoja) => hoja.name)).toEqual(['Resumen', 'Ordenes', 'Materiales por orden']);
    expect(libro.getWorksheet('Resumen')?.getCell('B2').value).toBe('2026-11-01');
    expect(libro.getWorksheet('Ordenes')?.getCell('F2').value).toBe('kg');
    expect(libro.getWorksheet('Ordenes')?.getCell('J2').value).toBe('10.0000');
    expect(libro.getWorksheet('Materiales por orden')?.getCell('F2').value).toBe('3.0000');
    expect(libro.getWorksheet('Resumen')?.getCell('D10').value).toBe('10.0000');
  });

  it('crea un PDF válido y pagina un reporte extenso', async () => {
    const contenido = await new PdfExportador().generar(reporte(45));
    expect(contenido.subarray(0, 5).toString()).toBe('%PDF-');
    const documento = await PDFDocument.load(contenido);
    expect(documento.getPageCount()).toBeGreaterThan(1);
  });

  it.each([0, 1])('ambos formatos se abren con %s ordenes', async (cantidadOrdenes) => {
    const datos = reporte(cantidadOrdenes);
    const [pdf, xlsx] = await Promise.all([new PdfExportador().generar(datos), new ExcelExportador().generar(datos)]);
    await expect(PDFDocument.load(pdf)).resolves.toBeDefined();
    const libro = new ExcelJS.Workbook();
    await expect(libro.xlsx.load(xlsx as any)).resolves.toBeDefined();
  });
});

function datosKpis(conDatos: boolean) {
  const periodoAnterior = { desde: '2026-11-02', hasta: '2026-11-08' };
  return prepararExportacionKpis('produccion', { desde: '2026-11-09', hasta: '2026-11-15' }, [
    {
      kpi: 'MERMA', unidad: '%', sentido: 'MENOR_ES_MEJOR', desviacionPct: null,
      valor: conDatos ? 5.25 : null, meta: 4, color: conDatos ? 'ROJO' : null,
      comparacion: {
        valorAnterior: conDatos ? 10 : null, variacionAbsoluta: conDatos ? -4.75 : null,
        variacionPorcentual: conDatos ? -47.5 : null, tendencia: conDatos ? 'MEJORA' : 'SIN_COMPARACION',
        texto: '', periodoAnterior,
      },
    },
    { kpi: 'FPY', unidad: '%', sentido: 'MAYOR_ES_MEJOR', desviacionPct: null, valor: null, meta: null, color: null },
  ]);
}

async function abrirExcel(contenido: Buffer) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(contenido as any);
  return libro;
}

const filaDe = (hoja: ExcelJS.Worksheet, numero: number) => (hoja.getRow(numero).values as unknown[]).slice(1);

describe('ABC-517: exportación de KPIs', () => {
  it('el XLSX trae valor, meta, semáforo, variación y periodo, con números reales', async () => {
    const datos = datosKpis(true);
    const libro = await abrirExcel(await new ExcelExportador().generarKpis(plantillaKpis(datos), datos.generadoEn));

    expect(libro.worksheets.map((hoja) => hoja.name)).toEqual(['Resumen', 'KPIs']);
    const resumen = libro.getWorksheet('Resumen')!;
    expect(resumen.getCell('B2').value).toBe('09/11/2026 al 15/11/2026');
    expect(resumen.getCell('B3').value).toBe('02/11/2026 al 08/11/2026');
    expect(JSON.stringify(resumen.getSheetValues())).not.toContain(AVISO_SIN_DATOS);
    const hoja = libro.getWorksheet('KPIs')!;
    expect(filaDe(hoja, 2)).toEqual(['Merma de materia prima', '%', 5.25, 4, 'Fuera de meta', 10, -4.75, -47.5, 'Mejora']);
    expect(filaDe(hoja, 3)).toEqual(['Conformes a la primera (FPY)', '%', 'Sin datos', 'Sin meta', 'Sin color',
      'Sin datos', 'Sin comparación', 'Sin comparación', 'Sin comparación']);
  });

  it('sin datos genera el XLSX con el aviso y sin convertir null en cero', async () => {
    const datos = datosKpis(false);
    const libro = await abrirExcel(await new ExcelExportador().generarKpis(plantillaKpis(datos), datos.generadoEn));
    expect(JSON.stringify(libro.getWorksheet('Resumen')!.getSheetValues())).toContain(AVISO_SIN_DATOS);
    expect(libro.getWorksheet('KPIs')!.getCell('C2').value).toBe('Sin datos');
  });

  it('un valor cero es un dato real y no dispara el aviso', () => {
    const datos = datosKpis(false);
    datos.filas[0].valor = 0;
    expect(plantillaKpis(datos).informacion.map(([dato]) => dato)).not.toContain('Aviso');
    expect(plantillaKpis(datos).filas[0][2]).toBe(0);
  });

  it.each([true, false])('el PDF se abre en una página (con datos: %s)', async (conDatos) => {
    const datos = datosKpis(conDatos);
    const contenido = await new PdfExportador().generarKpis(plantillaKpis(datos), datos.generadoEn);
    expect(contenido.subarray(0, 5).toString()).toBe('%PDF-');
    const documento = await PDFDocument.load(contenido);
    expect(documento.getPageCount()).toBe(1);
    expect(documento.getTitle()).toBe('KPIs de Producción');
  });

  it.each([
    [FormatoExportacionKpis.PDF, 'application/pdf'],
    [FormatoExportacionKpis.EXCEL, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ])('entrega el archivo %s como descarga con el periodo en el nombre', async (formato, tipo) => {
    const archivo = await exportarKpis(datosKpis(true), formato);
    expect(archivo.getHeaders()).toMatchObject({
      type: tipo, disposition: `attachment; filename="kpis-produccion_2026-11-09_a_2026-11-15.${formato}"`,
    });
  });
});
