import type { SentidoKpi } from './entities/meta-kpi.entity';

export type TendenciaKpi = 'MEJORA' | 'EMPEORA' | 'SIN_CAMBIO' | 'SIN_COMPARACION';

export interface RangoPeriodoAnterior {
  desde: Date;
  hasta: Date;
  strDesde: string;
  strHasta: string;
  dias: number;
}

export interface ComparacionPeriodoKpi {
  valorAnterior: number | null;
  variacionAbsoluta: number | null;
  variacionPorcentual: number | null;
  tendencia: TendenciaKpi;
  texto: string;
  periodoAnterior: { desde: string; hasta: string } | null;
}

const MS_POR_DIA = 86_400_000;

function inicioDiaUtc(fecha: Date): number {
  return Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());
}

function formatearFechaUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Calcula el periodo inmediatamente anterior de igual duración (en días calendario UTC)
 * dado un rango [fechaDesde, fechaHasta] acotado en ambos extremos (ABC-504).
 */
export function calcularPeriodoAnterior(
  fechaDesde: Date | null,
  fechaHasta: Date | null,
): RangoPeriodoAnterior | null {
  if (!fechaDesde || !fechaHasta) return null;
  const inicioMs = inicioDiaUtc(fechaDesde);
  const finMs = inicioDiaUtc(fechaHasta);
  if (finMs < inicioMs) return null;

  const dias = Math.round((finMs - inicioMs) / MS_POR_DIA) + 1;
  const prevHastaInicioMs = inicioMs - MS_POR_DIA;
  const prevDesdeInicioMs = inicioMs - dias * MS_POR_DIA;

  return {
    desde: new Date(prevDesdeInicioMs),
    hasta: new Date(prevHastaInicioMs + MS_POR_DIA - 1),
    strDesde: formatearFechaUtc(prevDesdeInicioMs),
    strHasta: formatearFechaUtc(prevHastaInicioMs),
    dias,
  };
}

/**
 * Calcula la variación absoluta, porcentual y si el KPI mejoró o empeoró
 * respetando el sentido (MAYOR_ES_MEJOR / MENOR_ES_MEJOR) (ABC-504).
 */
export function calcularComparacionPeriodo(
  valorActual: number | null | undefined,
  valorAnterior: number | null | undefined,
  sentido: SentidoKpi,
  periodoAnterior: { desde: string; hasta: string } | null,
): ComparacionPeriodoKpi {
  if (
    valorActual === null || valorActual === undefined || !Number.isFinite(valorActual) ||
    valorAnterior === null || valorAnterior === undefined || !Number.isFinite(valorAnterior)
  ) {
    return {
      valorAnterior: valorAnterior !== undefined && valorAnterior !== null && Number.isFinite(valorAnterior)
        ? valorAnterior
        : null,
      variacionAbsoluta: null,
      variacionPorcentual: null,
      tendencia: 'SIN_COMPARACION',
      texto: 'sin comparación',
      periodoAnterior,
    };
  }

  const variacionAbsoluta = Number((valorActual - valorAnterior).toFixed(2));
  const variacionPorcentual =
    valorAnterior === 0
      ? null
      : Number((((valorActual - valorAnterior) / Math.abs(valorAnterior)) * 100).toFixed(2));

  let tendencia: TendenciaKpi = 'SIN_CAMBIO';
  let texto = 'sin cambio';
  if (variacionAbsoluta !== 0) {
    const mejoro = sentido === 'MAYOR_ES_MEJOR' ? variacionAbsoluta > 0 : variacionAbsoluta < 0;
    tendencia = mejoro ? 'MEJORA' : 'EMPEORA';
    texto = mejoro ? 'mejora' : 'empeora';
  }

  return {
    valorAnterior,
    variacionAbsoluta,
    variacionPorcentual,
    tendencia,
    texto,
    periodoAnterior,
  };
}
