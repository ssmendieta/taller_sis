import type { KpiSemaforoResponse } from './dashboard.interface';

// ABC-516: mismo contrato en los dos servicios, que se construyen y despliegan por separado.
export interface DatosExportacionKpis {
  version: 1;
  area: 'produccion' | 'logistica';
  generadoEn: string;
  periodo: { desde: string | null; hasta: string | null };
  columnas: Array<{ clave: string; titulo: string }>;
  filas: Array<{
    kpi: string; nombre: string; valor: number | null; unidad: string;
    meta: number | null; semaforo: string | null; sentido: string;
    valorAnterior: number | null; variacionAbsoluta: number | null;
    unidadVariacionAbsoluta: string; variacionPorcentual: number | null;
    tendencia: string; periodoAnterior: { desde: string; hasta: string } | null;
  }>;
}

const NOMBRES: Record<string, string> = {
  CUMPLIMIENTO_FECHA: 'Cumplimiento de fecha', TIEMPO_CICLO: 'Tiempo de ciclo',
  FPY: 'Conformes a la primera (FPY)', MERMA: 'Merma de materia prima',
  TIEMPO_ATENCION: 'Tiempo de atención', ENTREGAS_A_TIEMPO: 'Entregas a tiempo',
  INCIDENCIAS_RUTA: 'Tasa de incidencias por 100 paradas', USO_CAPACIDAD: 'Uso de capacidad',
};
const COLUMNAS = [
  ['kpi', 'Código'], ['nombre', 'Indicador'], ['valor', 'Valor'], ['unidad', 'Unidad'],
  ['meta', 'Meta'], ['semaforo', 'Semáforo'], ['sentido', 'Sentido'],
  ['valorAnterior', 'Valor anterior'], ['variacionAbsoluta', 'Variación absoluta'],
  ['unidadVariacionAbsoluta', 'Unidad de variación absoluta'],
  ['variacionPorcentual', 'Variación relativa (%)'], ['tendencia', 'Tendencia'],
];
const numero = (v: number | null | undefined) => Number.isFinite(v) ? v as number : null;

/** Prepara datos numéricos para PDF/Excel; no calcula otro KPI ni sustituye null por cero. */
export function prepararExportacionKpis(
  area: DatosExportacionKpis['area'],
  filtro: { desde?: string; hasta?: string },
  kpis: KpiSemaforoResponse[],
): DatosExportacionKpis {
  return {
    version: 1, area, generadoEn: new Date().toISOString(),
    periodo: { desde: filtro.desde || null, hasta: filtro.hasta || null },
    columnas: COLUMNAS.map(([clave, titulo]) => ({ clave, titulo })),
    filas: kpis.map(k => ({
      kpi: k.kpi, nombre: NOMBRES[k.kpi] ?? k.kpi, valor: numero(k.valor),
      unidad: k.unidad, meta: numero(k.meta), semaforo: k.color, sentido: k.sentido,
      valorAnterior: numero(k.comparacion?.valorAnterior),
      variacionAbsoluta: numero(k.comparacion?.variacionAbsoluta),
      unidadVariacionAbsoluta: k.unidad === '%' ? 'puntos porcentuales' : k.unidad,
      variacionPorcentual: numero(k.comparacion?.variacionPorcentual),
      tendencia: k.comparacion?.tendencia ?? 'SIN_COMPARACION',
      periodoAnterior: k.comparacion?.periodoAnterior ? { ...k.comparacion.periodoAnterior } : null,
    })),
  };
}
