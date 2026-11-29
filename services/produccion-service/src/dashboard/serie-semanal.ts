export interface SemanaRango {
  semana: string;
  desde: Date;
  hasta: Date;
  strDesde: string;
  strHasta: string;
}

export interface PuntoSerieSemanalKpi {
  semana: string;
  desde: string;
  hasta: string;
  valor: number | null;
}

export interface SerieSemanalKpiResponse {
  kpi: string;
  unidad: string;
  semanas: number;
  puntos: PuntoSerieSemanalKpi[];
}

const MS_POR_DIA = 86_400_000;

function inicioDiaUtc(fecha: Date): number {
  return Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());
}

function formatearFechaUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calcula etiqueta ISO-8601 (YYYY-Www) para el lunes de la semana en UTC. */
export function etiquetaSemanaIso(lunesMs: number): string {
  const jueves = new Date(lunesMs + 3 * MS_POR_DIA);
  const anioIso = jueves.getUTCFullYear();
  const inicioAnio = Date.UTC(anioIso, 0, 1);
  const dias = Math.floor((jueves.getTime() - inicioAnio) / MS_POR_DIA);
  const numSemana = Math.floor(dias / 7) + 1;
  return `${anioIso}-W${String(numSemana).padStart(2, '0')}`;
}

/**
 * Genera una lista ordenada (de más antigua a más reciente) de semanas calendario UTC (lunes a domingo)
 * terminando en la semana de `fechaReferencia` (ABC-508).
 */
export function generarRangoSemanas(
  cantidad = 8,
  fechaReferencia: Date = new Date(),
): SemanaRango[] {
  const refMs = inicioDiaUtc(fechaReferencia);
  const diaSemana = new Date(refMs).getUTCDay(); // 0=Dom..6=Sab
  const offsetLunes = (diaSemana + 6) % 7;
  const lunesActualMs = refMs - offsetLunes * MS_POR_DIA;

  const resultado: SemanaRango[] = [];
  for (let i = cantidad - 1; i >= 0; i -= 1) {
    const desdeMs = lunesActualMs - i * 7 * MS_POR_DIA;
    const hastaDiaMs = desdeMs + 6 * MS_POR_DIA;
    resultado.push({
      semana: etiquetaSemanaIso(desdeMs),
      desde: new Date(desdeMs),
      hasta: new Date(hastaDiaMs + MS_POR_DIA - 1),
      strDesde: formatearFechaUtc(desdeMs),
      strHasta: formatearFechaUtc(hastaDiaMs),
    });
  }
  return resultado;
}
