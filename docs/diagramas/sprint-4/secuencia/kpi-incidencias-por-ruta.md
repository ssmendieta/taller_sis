# ABC-488: secuencia del cálculo y la consulta de incidencias por ruta

Diagrama de secuencia del KPI de Logística **incidencias por ruta despachada**. Corresponde a la subtarea **ABC-488** de la historia **ABC-422** y se elaboró junto con **ABC-486**, que implementó el cálculo en `logistica-service`. El widget es de **ABC-487**.

**Fórmula:** incidencias / rutas despachadas. **Tasa:** incidencias / entregas × 100.

Fuente: [`kpi-incidencias-por-ruta.mmd`](kpi-incidencias-por-ruta.mmd) · Exportación: [`kpi-incidencias-por-ruta.png`](kpi-incidencias-por-ruta.png)

![Secuencia del cálculo y la consulta de incidencias por ruta](kpi-incidencias-por-ruta.png)

---

## 1. Alcance

- **Incluido:**
  - el widget `WidgetIncidenciasRuta` con el periodo de `SelectorPeriodo` (`GET /dashboard/metricas`, campo `incidencias_por_ruta`);
  - el detalle `GET /dashboard/kpis/INCIDENCIAS_RUTA/detalle`, con las rutas de peor a mejor y el desglose por tipo.
- **No incluido:**
  - la tarjeta del semáforo (`GET /dashboard/kpis`), que usa la tasa por 100 entregas sobre todo el historial (ver [`meta-y-semaforo.md`](meta-y-semaforo.md));
  - el ranking por chofer o vehículo (ver [`kpis-por-chofer-vehiculo.md`](kpis-por-chofer-vehiculo.md));
  - el registro de incidencias en la ruta (ABC-380).
- **Frontend:** `DetalleKpiPage` muestra la tabla de rutas en el orden que devuelve el backend. El desglose por tipo (`por_tipo` e `incidencias_por_tipo`) ya llega en la respuesta, pero la tabla **todavía no tiene columnas por tipo**; eso debe revisarse cuando se agreguen.

## 2. Correspondencia con el código

| Participante | Archivo o recurso real |
| --- | --- |
| Widget | `frontend/src/components/logistica/dashboard/WidgetIncidenciasRuta.jsx`, dentro de `WidgetsDashboardLogistica.jsx` en `pages/DashboardLogisticaPage.jsx` |
| Detalle | `frontend/src/pages/DetalleKpiPage.jsx` (`TablaIncidencias`, vista `promedio`) |
| Servicio frontend | `frontend/src/services/dashboardLogisticaService.js`: `obtenerMetricasDashboardLogistica` y `obtenerDetalleKpiLogistica` |
| Controlador | `services/logistica-service/src/dashboard/dashboard.controller.ts`: `obtenerMetricas` y `obtenerDetalleKpi`, con `PermisoLogisticaGuard` y `logistica.rutas.consultar` |
| Servicio | `services/logistica-service/src/dashboard/dashboard.service.ts`: `consultarIncidenciasPorRuta`, `obtenerMetricas` y `obtenerDetalleKpi`. Cálculos en `kpis-recurso.ts`: `calcularPromedioIncidenciasRuta`, `calcularIncidenciasRuta`, `ordenarPeorAMejor` y `desglosePorTipo` |
| Rutas | Tablas `rutas` (`estado`, `fecha_programada`) y `rutas_paradas` (`estado_entrega`), de `rutas/` y `despacho/` |
| Incidencias | Tabla `incidencias_transporte` (`ruta_id`, `tipo`), de `incidencias/` (`TipoIncidencia`) |

## 3. Reglas que muestra el diagrama

| Regla | Dónde está |
| --- | --- |
| Cuentan las rutas `DESPACHADA` o `COMPLETADA`; las planificadas y canceladas no | SQL de `consultarIncidenciasPorRuta` |
| El periodo se filtra por la `fecha_programada` de la ruta, como el uso de capacidad | SQL de `consultarIncidenciasPorRuta` |
| Una ruta que salió sin incidencias (o sin paradas) cuenta en el denominador con 0 | `calcularPromedioIncidenciasRuta` |
| Promedio = incidencias / rutas despachadas, con 2 decimales. Sin rutas es `null` («sin datos»); 0 es un dato | `calcularPromedioIncidenciasRuta` |
| La tasa por 100 entregas (paradas no anuladas) se calcula aparte y no cambia el promedio | `calcularIncidenciasRuta` |
| Peor a mejor: tasa por 100 de mayor a menor; a igual tasa, más incidencias primero; rutas sin entregas (tasa `null`) al final | `ordenarPeorAMejor` |
| Desglose por tipo: los 6 tipos (`RETRASO`, `AVERIA_VEHICULO`, `CLIENTE_AUSENTE`, `DIRECCION_INCORRECTA`, `CARGA_DANADA`, `OTRO`) por ruta y del periodo, en cero si no hubo | `desglosePorTipo`, `jsonb_object_agg` en el SQL |
| Sin sesión 401; sin `logistica.rutas.consultar` 403; fecha inválida o `desde` posterior a `hasta` 400 | `PermisoLogisticaGuard`, `FiltroDashboardDto` y `parsearFechas` |

## 4. Pruebas que respaldan el diagrama

- `services/logistica-service/src/dashboard/dashboard.service.spec.ts`, bloque **ABC-486**. Cubre:
  - con incidencias, sin incidencias y sin rutas;
  - la tasa calculada aparte;
  - el filtro de periodo y el rango invertido;
  - el orden de peor a mejor y el desglose por tipo.
- `dashboard.incidencias-abc486.integracion.spec.ts`, por HTTP con PostgreSQL real: promedio, orden, desglose por tipo y periodo sin rutas.
- `dashboard.promedio-incidencias-abc487.integracion.spec.ts`: promedio frente a la tasa, rutas completadas, sin paradas y permisos.
- `frontend/scripts/widget-incidencias-ruta.test.mjs`: el widget.

## 5. Exportación

Desde `docs/diagramas/sprint-4/secuencia`, con `mermaid-cli` (mismo procedimiento que `docs/diagramas/sprint-3/README.md`):

```powershell
npx @mermaid-js/mermaid-cli -i kpi-incidencias-por-ruta.mmd -o kpi-incidencias-por-ruta.png -b white -s 2
```
