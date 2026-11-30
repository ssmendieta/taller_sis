import { StreamableFile } from '@nestjs/common';
import type { DatosExportacionKpis } from '../../dashboard/exportacion-kpis';

// ABC-517: plantilla de KPIs para PDF y Excel. Mismo contenido en los dos servicios,
// que se construyen y despliegan por separado. Solo presenta los datos de ABC-516:
// no calcula valores, colores ni variaciones.
export const AVISO_SIN_DATOS = 'Sin datos de KPI para el periodo seleccionado.';

export enum FormatoExportacionKpis {
  PDF = 'pdf',
  EXCEL = 'xlsx',
}

export type CeldaKpi = string | number;

export interface PlantillaKpis {
  titulo: string;
  informacion: Array<[string, string]>;
  columnas: Array<{ titulo: string; peso: number }>;
  filas: CeldaKpi[][];
}

// Mismos textos que el semáforo y la comparación del tablero.
const SEMAFOROS: Record<string, string> = { VERDE: 'En meta', AMARILLO: 'Cerca de la meta', ROJO: 'Fuera de meta' };
const TENDENCIAS: Record<string, string> = {
  MEJORA: 'Mejora', EMPEORA: 'Empeora', SIN_CAMBIO: 'Sin cambio', SIN_COMPARACION: 'Sin comparación',
};
const AREAS = { produccion: 'Producción', logistica: 'Logística' };

const horaBolivia = new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', dateStyle: 'medium', timeStyle: 'short' });
const numero = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 });

const fecha = (valor: string) => valor.slice(0, 10).split('-').reverse().join('/');

function etiquetaPeriodo({ desde, hasta }: { desde: string | null; hasta: string | null }): string {
  if (desde && hasta) return `${fecha(desde)} al ${fecha(hasta)}`;
  if (desde) return `Desde ${fecha(desde)}`;
  return hasta ? `Hasta ${fecha(hasta)}` : 'Todo el historial';
}

/** Texto de una celda para el PDF, con el mismo redondeo que el tablero. */
export const textoCelda = (celda: CeldaKpi) => (typeof celda === 'number' ? numero.format(celda) : celda);

export function plantillaKpis(datos: DatosExportacionKpis): PlantillaKpis {
  const anterior = datos.filas.find((f) => f.periodoAnterior)?.periodoAnterior;
  const informacion: Array<[string, string]> = [
    ['Periodo', etiquetaPeriodo(datos.periodo)],
    ['Periodo anterior', anterior ? etiquetaPeriodo(anterior) : 'Sin comparación (requiere fecha desde y hasta)'],
    // El formato local usa espacios especiales que las fuentes estándar del PDF no tienen.
    ['Generado en Bolivia', horaBolivia.format(new Date(datos.generadoEn)).replace(/\s/g, ' ')],
    ['Variación', 'En la unidad del indicador; en los indicadores en % son puntos porcentuales.'],
  ];
  if (datos.filas.every((f) => f.valor === null)) informacion.push(['Aviso', AVISO_SIN_DATOS]);

  return {
    titulo: `KPIs de ${AREAS[datos.area]}`,
    informacion,
    columnas: [
      { titulo: 'Indicador', peso: 22 }, { titulo: 'Unidad', peso: 8 }, { titulo: 'Valor', peso: 9 },
      { titulo: 'Meta', peso: 9 }, { titulo: 'Semáforo', peso: 13 }, { titulo: 'Valor anterior', peso: 10 },
      { titulo: 'Variación', peso: 11 }, { titulo: 'Variación relativa (%)', peso: 11 }, { titulo: 'Tendencia', peso: 12 },
    ],
    filas: datos.filas.map((f) => [
      f.nombre,
      f.unidad,
      f.valor ?? 'Sin datos',
      f.meta ?? 'Sin meta',
      SEMAFOROS[f.semaforo ?? ''] ?? 'Sin color',
      f.valorAnterior ?? 'Sin datos',
      f.variacionAbsoluta ?? 'Sin comparación',
      f.variacionPorcentual ?? (f.valorAnterior === 0 ? 'No calculable' : 'Sin comparación'),
      TENDENCIAS[f.tendencia] ?? f.tendencia,
    ]),
  };
}

export function archivoKpis(datos: DatosExportacionKpis, formato: FormatoExportacionKpis, contenido: Buffer): StreamableFile {
  const { desde, hasta } = datos.periodo;
  const periodo = desde || hasta ? `${desde?.slice(0, 10) ?? 'inicio'}_a_${hasta?.slice(0, 10) ?? 'hoy'}` : 'historial';
  return new StreamableFile(contenido, {
    type: formato === FormatoExportacionKpis.PDF
      ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="kpis-${datos.area}_${periodo}.${formato}"`,
    length: contenido.length,
  });
}
