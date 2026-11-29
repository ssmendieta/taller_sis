// ABC-474 (HU ABC-419): merma de materia prima frente al consumo real.
// Lógica pura: no consulta la base. La usan el dashboard, el semáforo y la serie semanal.

/** Suma de pérdidas o de consumos de un material en una unidad, dentro del periodo. */
export interface FilaMermaMaterial {
  origen: 'PERDIDA' | 'CONSUMO';
  material_id: string;
  material_codigo: string | null;
  material_nombre: string | null;
  unidad: string;
  cantidad: number | string;
}

export type Magnitud = 'MASA' | 'VOLUMEN' | 'LONGITUD' | 'CONTEO' | 'CAJA' | 'PAQUETE';

/**
 * Unidades permitidas en pérdidas y consumos (mismo CHECK en ambas tablas) y su
 * equivalencia con la unidad base de su magnitud. Caja y paquete no tienen
 * contenido fijo, así que solo se comparan consigo mismas.
 */
export const UNIDADES_MERMA: Readonly<Record<string, { magnitud: Magnitud; base: string; factor: number }>> = {
  kg: { magnitud: 'MASA', base: 'kg', factor: 1 },
  g: { magnitud: 'MASA', base: 'kg', factor: 0.001 },
  l: { magnitud: 'VOLUMEN', base: 'l', factor: 1 },
  ml: { magnitud: 'VOLUMEN', base: 'l', factor: 0.001 },
  m: { magnitud: 'LONGITUD', base: 'm', factor: 1 },
  cm: { magnitud: 'LONGITUD', base: 'm', factor: 0.01 },
  unidad: { magnitud: 'CONTEO', base: 'unidad', factor: 1 },
  docena: { magnitud: 'CONTEO', base: 'unidad', factor: 12 },
  caja: { magnitud: 'CAJA', base: 'caja', factor: 1 },
  paquete: { magnitud: 'PAQUETE', base: 'paquete', factor: 1 },
};

export interface MermaMaterial {
  material_id: string;
  material_codigo: string;
  material_nombre: string;
  magnitud: Magnitud;
  /** Unidad base en la que se expresan pérdida y consumo. */
  unidad: string;
  perdida: number;
  consumo: number;
  /** null = sin consumo comparable en el periodo (no se divide por cero). */
  porcentaje: number | null;
  motivo: 'SIN_CONSUMO' | null;
}

export interface MermaResponse {
  /** Merma / consumo real en %. null = sin consumo registrado en el periodo («sin datos»). */
  porcentaje: number | null;
  /** Materiales con consumo en el periodo (entran al cálculo). */
  materiales_con_consumo: number;
  /** Materiales con pérdidas sin consumo comparable (no entran al cálculo). */
  materiales_sin_consumo: number;
  por_material: MermaMaterial[];
  unidad: '%';
}

const redondear = (n: number, decimales: number) => Number(n.toFixed(decimales));
const pct = (parte: number, total: number) => (total > 0 ? redondear((parte / total) * 100, 2) : null);

/**
 * Agrupa por material y magnitud, en la unidad base. Dentro de una magnitud aplica
 * Σ merma / Σ consumo; con varias magnitudes (p. ej. kg y litros) promedia la merma
 * de cada una, para no sumar cantidades de distinta naturaleza.
 */
export function calcularMerma(filas: FilaMermaMaterial[]): MermaResponse {
  const materiales = new Map<string, MermaMaterial>();

  for (const f of filas || []) {
    // Filas sin origen u otras unidades no pertenecen a este cálculo.
    const unidad = UNIDADES_MERMA[String(f.unidad)];
    if ((f.origen !== 'PERDIDA' && f.origen !== 'CONSUMO') || !unidad) continue;
    const cantidad = Number(f.cantidad) * unidad.factor;
    if (!Number.isFinite(cantidad) || cantidad <= 0) continue;

    const clave = `${f.material_id}|${unidad.magnitud}`;
    const m = materiales.get(clave) ?? {
      material_id: String(f.material_id),
      material_codigo: f.material_codigo || 'SIN-CODIGO',
      material_nombre: f.material_nombre || 'Material desconocido',
      magnitud: unidad.magnitud,
      unidad: unidad.base,
      perdida: 0,
      consumo: 0,
      porcentaje: null,
      motivo: null,
    };
    if (f.origen === 'PERDIDA') m.perdida += cantidad;
    else m.consumo += cantidad;
    materiales.set(clave, m);
  }

  const porMagnitud = new Map<Magnitud, { perdida: number; consumo: number }>();
  const porMaterial = [...materiales.values()].map((m) => {
    const perdida = redondear(m.perdida, 4);
    const consumo = redondear(m.consumo, 4);
    if (consumo > 0) {
      const g = porMagnitud.get(m.magnitud) ?? { perdida: 0, consumo: 0 };
      g.perdida += m.perdida;
      g.consumo += m.consumo;
      porMagnitud.set(m.magnitud, g);
    }
    return { ...m, perdida, consumo, porcentaje: pct(m.perdida, m.consumo), motivo: consumo > 0 ? null : 'SIN_CONSUMO' as const };
  });

  const porcentajes = [...porMagnitud.values()].map((g) => (g.perdida / g.consumo) * 100);
  const porcentaje = porcentajes.length
    ? redondear(porcentajes.reduce((s, x) => s + x, 0) / porcentajes.length, 2)
    : null;

  porMaterial.sort((a, b) =>
    (b.porcentaje ?? -1) - (a.porcentaje ?? -1) || a.material_codigo.localeCompare(b.material_codigo));

  return {
    porcentaje,
    materiales_con_consumo: porMaterial.filter((m) => m.motivo === null).length,
    materiales_sin_consumo: porMaterial.filter((m) => m.motivo === 'SIN_CONSUMO').length,
    por_material: porMaterial,
    unidad: '%',
  };
}
