# ABC-476: secuencia del cálculo y la consulta de la merma

Diagrama de secuencia del KPI de Producción **merma de materia prima frente al consumo real**. Corresponde a la subtarea **ABC-476** de la historia **ABC-419** y se elaboró junto con **ABC-474**, que implementó el cálculo en `produccion-service`.

**Fórmula:** materia prima perdida (merma) / consumo real de materia prima del periodo × 100.

Fuente: [`kpi-merma.mmd`](kpi-merma.mmd) · Exportación: [`kpi-merma.png`](kpi-merma.png)

![Secuencia del cálculo y la consulta de la merma](kpi-merma.png)

---

## 1. Alcance

- **Incluido:**
  - consulta de métricas con filtro de periodo (`GET /dashboard/metricas`, campo `merma`);
  - cálculo en unidades compatibles (`merma.ts`);
  - tarjeta del KPI `MERMA` con meta y semáforo (`GET /dashboard/kpis`).
- **No incluido:**
  - la configuración de metas (ver [`meta-y-semaforo.md`](meta-y-semaforo.md));
  - el registro de pérdidas y consumos en la orden (ABC-74 y ABC-71).
- **Frontend:**
  - `obtenerMetricasDashboard` y la tarjeta genérica `TarjetasKpi` ya existen, y la tarjeta ya muestra el valor de `MERMA` con su color.
  - El widget de merma con periodo **todavía no existe** en el repositorio. Su participación en la parte A es la prevista, siguiendo el patrón de FPY, tiempo de ciclo y cumplimiento de fecha, y debe revisarse cuando se implemente.
  - El detalle `/dashboard/kpis/MERMA/detalle` aún responde `disponible: false`.

## 2. Correspondencia con el código

| Participante | Archivo o recurso real |
| --- | --- |
| Widget / tarjeta | `frontend/src/components/kpis/TarjetasKpi.jsx` (`AREAS_KPI.produccion.listar`, nombre en `services/kpis.js`); widget de merma previsto en el dashboard de Producción |
| Servicio frontend | `frontend/src/services/dashboardService.js`: `obtenerMetricasDashboard` y `obtenerKpisProduccion` |
| Controlador | `services/produccion-service/src/dashboard/dashboard.controller.ts`: `obtenerMetricas` y `obtenerKpis`, con `PermisoProduccionGuard` y `ordenes.consultar` |
| Servicio | `services/produccion-service/src/dashboard/dashboard.service.ts`: `parsearFechas`, `consultarMerma`, `obtenerValorKpi('MERMA')` y `obtenerKpisConSemaforo`; cálculo en `merma.ts` (`calcularMerma`, `UNIDADES_MERMA`) |
| Pérdidas | Tabla `perdidas_materia_prima` (entidad de `perdidas-materia-prima/`, registradas por `PerdidasMateriaPrimaService`) |
| Consumos | Tabla `consumos_material` (entidad de `consumos-material/`, registrados por `ConsumosMaterialService`) |

## 3. Reglas que muestra el diagrama

| Regla | Dónde está |
| --- | --- |
| Pérdidas y consumos del periodo se filtran por su `fecha_hora`. `desde` y `hasta` son días UTC inclusivos y cualquiera de los dos puede faltar | `parsearFechas` y SQL de `consultarMerma` |
| Una sola consulta (`UNION ALL`) suma cantidades por material y unidad, con origen `PERDIDA` o `CONSUMO` | SQL de `consultarMerma` |
| Unidades compatibles: g→kg, ml→l, cm→m, docena→12 unidades. Caja y paquete no se convierten | `UNIDADES_MERMA` en `merma.ts` |
| Cada material compara su pérdida con su propio consumo. Si tiene pérdida pero no consumo comparable, queda `SIN_CONSUMO` y no entra al cálculo | `calcularMerma` |
| Dentro de una magnitud: Σ merma / Σ consumo. Con varias magnitudes (p. ej. kg y litros) se promedia la merma de cada una, sin sumar cantidades de distinta naturaleza | `calcularMerma` |
| Sin consumo en el periodo: `porcentaje = null` («sin datos»), sin dividir por cero. 0 % es válido cuando no hubo pérdidas | `calcularMerma` |
| La tarjeta del semáforo usa el mismo cálculo sobre todo el historial. La meta inicial es 5 %, con «menor es mejor» | `obtenerValorKpi`, migración `CrearMetasKpi` |
| Fecha inválida o `desde` posterior a `hasta` da 400; sin sesión 401; sin `ordenes.consultar` 403 | `FiltroDashboardDto`, `parsearFechas` y `PermisoProduccionGuard` |

## 4. Pruebas que respaldan el diagrama

`services/produccion-service/src/dashboard/dashboard.service.spec.ts`, bloque **ABC-474**, cubre:
- con pérdidas y varios materiales;
- sin pérdidas (0 %) y sin consumo (`null`);
- pérdida sin consumo comparable;
- conversión de unidades y magnitudes mixtas;
- filtro de periodo, cerrado y abierto, y rango invertido;
- semáforo con el mismo valor que el dashboard.

## 5. Exportación

Desde `docs/diagramas/sprint-4/secuencia`, con `mermaid-cli` (mismo procedimiento que `docs/diagramas/sprint-3/README.md`):

```powershell
npx @mermaid-js/mermaid-cli -i kpi-merma.mmd -o kpi-merma.png -b white -s 2
```
