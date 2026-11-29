import { DataSource } from 'typeorm';
import { DashboardService } from './dashboard.service';
import { desglosePorTipo, ordenarPeorAMejor, FilaIncidenciasRuta, calcularIncidenciasRuta } from './kpis-recurso';
import { TipoIncidencia } from '../incidencias/entities/tipo-incidencia.enum';

describe('ABC-532: calcular tasa por 100 entregas y desglose por tipo (HU ABC-422)', () => {
  const ceros = Object.fromEntries(Object.values(TipoIncidencia).map((t) => [t, 0]));

  const crearRuta = (
    id: string,
    entregas: number,
    porTipo: Record<string, number> = {},
    fecha = '2026-11-10',
    estado = 'DESPACHADA',
  ): FilaIncidenciasRuta => ({
    ruta_id: id,
    fecha_programada: fecha,
    estado,
    chofer_externo_id: 'CHO-1',
    vehiculo_externo_id: 'VEH-1',
    entregas,
    incidencias: Object.values(porTipo).reduce((s, n) => s + n, 0),
    por_tipo: porTipo,
  });

  describe('Paso 1 y 2: cálculo de tasa por 100 entregas evitando división por cero', () => {
    it('calcula la tasa proporcional exacta: incidencias / entregas * 100', () => {
      // 4 incidencias en 20 entregas = 20 por cada 100
      const filas = [crearRuta('1', 12, { RETRASO: 2 }), crearRuta('2', 8, { OTRO: 2 })];
      const resultado = calcularIncidenciasRuta(filas);
      expect(resultado).toEqual({
        por_100: 20,
        incidencias: 4,
        entregas: 20,
        unidad: 'por 100',
      });
    });

    it('redondea la tasa a dos decimales cuando la división es inexacta', () => {
      // 1 incidencia en 3 entregas = 33.33 por 100
      const filas = [crearRuta('1', 3, { RETRASO: 1 })];
      const resultado = calcularIncidenciasRuta(filas);
      expect(resultado.por_100).toBe(33.33);
      expect(resultado.incidencias).toBe(1);
      expect(resultado.entregas).toBe(3);
    });

    it('devuelve 0 por 100 cuando hay entregas realizadas pero 0 incidencias (valor legítimo, no null)', () => {
      const filas = [crearRuta('1', 10), crearRuta('2', 5)];
      const resultado = calcularIncidenciasRuta(filas);
      expect(resultado).toEqual({
        por_100: 0,
        incidencias: 0,
        entregas: 15,
        unidad: 'por 100',
      });
    });

    it('sin entregas: devuelve tasa null (evita división por cero)', () => {
      const filasConCeroEntregas = [crearRuta('1', 0, { AVERIA_VEHICULO: 1 })];
      expect(calcularIncidenciasRuta(filasConCeroEntregas).por_100).toBeNull();

      const filasVacias: FilaIncidenciasRuta[] = [];
      expect(calcularIncidenciasRuta(filasVacias)).toEqual({
        por_100: null,
        incidencias: 0,
        entregas: 0,
        unidad: 'por 100',
      });
    });
  });

  describe('Paso 3: agrupación y desglose por tipo de incidencia', () => {
    it('agrupa todas las incidencias por tipo incluyendo todas las categorías del catálogo en cero si no ocurrieron', () => {
      const filas = [
        crearRuta('1', 5, { RETRASO: 3, CARGA_DANADA: 1 }),
        crearRuta('2', 5, { RETRASO: 1, CLIENTE_AUSENTE: 2 }),
      ];

      const desglose = desglosePorTipo(filas);
      expect(desglose).toEqual({
        ...ceros,
        RETRASO: 4,
        CARGA_DANADA: 1,
        CLIENTE_AUSENTE: 2,
      });
    });

    it('una ruta sin incidencias produce un desglose completo con todas las categorías en 0', () => {
      const filas = [crearRuta('1', 10)];
      const desglose = desglosePorTipo(filas);
      expect(desglose).toEqual(ceros);
    });

    it('ignora claves desconocidas o registros con por_tipo nulo de forma robusta', () => {
      const filas: FilaIncidenciasRuta[] = [
        { ...crearRuta('1', 5), por_tipo: null },
        { ...crearRuta('2', 5), por_tipo: { TIPO_INEXISTENTE: 10, OTRO: 2 } },
      ];
      expect(desglosePorTipo(filas)).toEqual({
        ...ceros,
        OTRO: 2,
      });
    });
  });

  describe('Paso 4: exposición en el endpoint de detalle de KPI y ordenamiento de peor a mejor', () => {
    it('expone en el detalle de INCIDENCIAS_RUTA el valor general, incidencias_por_tipo y registros ordenados por tasa descendente', async () => {
      const filas = [
        crearRuta('1', 10, { RETRASO: 1 }), // tasa = 10 por 100
        crearRuta('2', 2, { RETRASO: 1, DIRECCION_INCORRECTA: 1 }), // tasa = 100 por 100 (peor)
        crearRuta('3', 5), // tasa = 0 por 100 (mejor)
        crearRuta('4', 4, { OTRO: 1 }), // tasa = 25 por 100
      ];

      const query = jest.fn(async (sql: string) => (sql.includes('AS por_tipo') ? filas : []));
      const service = new DashboardService({ query } as unknown as DataSource);

      const detalle = await service.obtenerDetalleKpi('INCIDENCIAS_RUTA');

      // Tasa general del periodo: (1 + 2 + 0 + 1) / (10 + 2 + 5 + 4) * 100 = 4 / 21 * 100 = 19.05
      expect(detalle.valor).toBe(19.05);
      expect(detalle.unidad).toBe('por 100');

      // Desglose global del periodo
      expect(detalle.incidencias_por_tipo).toEqual({
        ...ceros,
        RETRASO: 2,
        DIRECCION_INCORRECTA: 1,
        OTRO: 1,
      });

      // Registros ordenados de peor a mejor tasa: Ruta 2 (100) -> Ruta 4 (25) -> Ruta 1 (10) -> Ruta 3 (0)
      expect(detalle.registros.map((r: any) => [r.id, r.valor, r.entregas, r.incidencias])).toEqual([
        ['2', 100, 2, 2],
        ['4', 25, 4, 1],
        ['1', 10, 10, 1],
        ['3', 0, 5, 0],
      ]);

      // Cada registro individual expone su por_tipo completo
      const registro2: any = detalle.registros[0];
      expect(registro2.por_tipo).toEqual({
        ...ceros,
        RETRASO: 1,
        DIRECCION_INCORRECTA: 1,
      });
    });

    it('ordena rutas sin entregas al final del grupo ordenadas por cantidad de incidencias', () => {
      const filas = [
        crearRuta('1', 5, { RETRASO: 1 }), // tasa: 20
        crearRuta('2', 0, { AVERIA_VEHICULO: 3 }), // tasa: null, 3 incidencias
        crearRuta('3', 0, { AVERIA_VEHICULO: 1 }), // tasa: null, 1 incidencia
        crearRuta('4', 2, { RETRASO: 1 }), // tasa: 50
      ];

      const ordenadas = ordenarPeorAMejor(filas);
      expect(ordenadas.map((r) => r.ruta_id)).toEqual(['4', '1', '2', '3']);
    });
  });
});
