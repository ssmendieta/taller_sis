# ABC-484: secuencia del cálculo y la consulta de entregas a tiempo

Diagrama de secuencia del KPI de puntualidad de Logística: porcentaje de entregas
hechas hasta su fecha programada. Corresponde a la subtarea **ABC-484** de la
historia **ABC-421** y se elaboró junto con **ABC-482** (cálculo en
`logistica-service`). El widget del dashboard es de **ABC-483**. La hora real de
entrega viene de **ABC-414** (`rutas_paradas.entregada_en`).

Fuente: [`kpi-entregas-a-tiempo.mmd`](kpi-entregas-a-tiempo.mmd) · Exportación:
[`kpi-entregas-a-tiempo.png`](kpi-entregas-a-tiempo.png)

![Secuencia del cálculo y la consulta de entregas a tiempo](kpi-entregas-a-tiempo.png)

**Fórmula:** entregas con hora real ≤ fecha programada / entregas realizadas.

---

## 1. Alcance

- **Incluido:** el widget `WidgetEntregasATiempo` dentro de `WidgetsDashboardLogistica`
  (filtrado por el periodo de `SelectorPeriodo`), `GET /dashboard/metricas`
  (`DashboardService.obtenerMetricas`) y el detalle que se abre con **Ver entregas**
  (`GET /dashboard/kpis/ENTREGAS_A_TIEMPO/detalle`).
- **No incluido:** la tarjeta de semáforo (`TarjetasKpi`, `GET /dashboard/kpis`), que
  usa el mismo cálculo sobre todo el historial y ya está en
  [`meta-y-semaforo.md`](meta-y-semaforo.md), y el ranking por chofer o vehículo, que
  está en [`kpis-por-chofer-vehiculo.md`](kpis-por-chofer-vehiculo.md).

## 2. Correspondencia con el código

| Participante | Archivo o recurso real |
| --- | --- |
| Widget | `frontend/src/components/logistica/dashboard/WidgetEntregasATiempo.jsx`, dentro de `WidgetsDashboardLogistica.jsx` en `pages/DashboardLogisticaPage.jsx` |
| Servicio frontend | `frontend/src/services/dashboardLogisticaService.js`: `obtenerMetricasDashboardLogistica` y `obtenerDetalleKpiLogistica` |
| Controlador | `services/logistica-service/src/dashboard/dashboard.controller.ts`: `obtenerMetricas` y `obtenerDetalleKpi`, con `PermisoLogisticaGuard` y `logistica.rutas.consultar` |
| Servicio | `services/logistica-service/src/dashboard/dashboard.service.ts`: `parsearFechas`, `consultarEntregasRealizadas` y `obtenerDetalleKpi`; fórmula en `kpis-recurso.ts` (`calcularEntregasATiempo`) |
| Paradas | Tablas `rutas_paradas` (entidad `rutas/entities/ruta-parada.entity.ts`, columna `entregada_en`) y `rutas` (`fecha_programada`) |

## 3. Reglas que muestra el diagrama

| Regla | Dónde está |
| --- | --- |
| Cuenta solo paradas `ENTREGADA` con hora real (`entregada_en IS NOT NULL`) de rutas `DESPACHADA` o `COMPLETADA` | SQL de `consultarEntregasRealizadas` |
| A tiempo = la fecha de `entregada_en` en hora de Bolivia (`America/La_Paz`) es menor o igual a `rutas.fecha_programada`. La parada no tiene hora programada propia: se usa el día programado de su ruta | SQL de `consultarEntregasRealizadas`, `ZONA_HORARIA_NEGOCIO` en `kpis-recurso.ts` |
| El periodo filtra por la hora real de entrega; `desde`/`hasta` son días UTC inclusivos y cualquiera puede faltar | `parsearFechas` y SQL de `consultarEntregasRealizadas` |
| Fecha inválida o `desde` posterior a `hasta` da 400 | `FiltroDashboardDto` y `parsearFechas` |
| Porcentaje con 2 decimales; sin entregas es `null` y el widget muestra «Sin datos» (0 % es un resultado válido) | `calcularEntregasATiempo` y `WidgetEntregasATiempo.jsx` |
| El detalle usa las mismas filas, por lo que su valor coincide con el del widget | `obtenerDetalleKpi` |

## 4. Diagrama

```mermaid
sequenceDiagram
    autonumber
    actor L as Encargado de Logística
    participant W as WidgetEntregasATiempo (WidgetsDashboardLogistica)
    participant D as DetalleKpiPage
    participant F as dashboardLogisticaService.js
    participant G as API Gateway
    participant A as auth-service
    participant C as DashboardController
    participant S as DashboardService
    participant DB as logistica_db (rutas_paradas, rutas)

    rect rgb(240, 240, 240)
    Note over L,DB: A. Widget del dashboard filtrado por periodo (ABC-482 y ABC-483)
    L->>W: Abrir DashboardLogisticaPage o cambiar el periodo (SelectorPeriodo, 30 días por defecto)
    W->>F: obtenerMetricasDashboardLogistica({ desde, hasta })
    F->>G: GET /api/logistica/dashboard/metricas?desde&hasta
    G->>C: GET /dashboard/metricas
    C->>A: GET /me con el token Bearer
    A-->>C: Identidad y permisos
    alt Sin sesión / sin logistica.rutas.consultar / fecha inválida o desde > hasta
        C-->>F: 401 / 403 / 400
        F-->>W: Error con el mensaje del servidor
        W-->>L: Mensaje de error y botón Reintentar
    else Permiso y filtro válidos
        C->>S: obtenerMetricas({ desde, hasta })
        S->>S: parsearFechas: desde 00:00:00 UTC, hasta 23:59:59.999 UTC
        S->>DB: consultarEntregasRealizadas(fechaDesde, fechaHasta)
        Note over DB: Paradas ENTREGADA con entregada_en (hora real, ABC-414)
        Note over DB: Solo rutas DESPACHADA o COMPLETADA
        Note over DB: Periodo sobre entregada_en
        Note over DB: a_tiempo = fecha de entregada_en en America/La_Paz <= rutas.fecha_programada
        DB-->>S: Filas por parada con a_tiempo
        S->>S: calcularEntregasATiempo(filas)
        alt Sin entregas realizadas
            Note over S: porcentaje = null, a_tiempo = 0, entregadas = 0
        else Hay entregas
            Note over S: porcentaje = a_tiempo / entregadas x 100, con 2 decimales
        end
        S-->>C: Métricas con entregas_a_tiempo { porcentaje, a_tiempo, entregadas, unidad }
        C-->>F: HTTP 200
        F-->>W: metricas.entregas_a_tiempo
        alt porcentaje es null
            W-->>L: "Sin datos" y "Sin entregas realizadas con hora real en el período."
        else porcentaje con valor
            W-->>L: Porcentaje, "X de N entregas realizadas llegaron a tiempo" y botón Ver entregas
        end
    end
    end

    rect rgb(240, 240, 240)
    Note over L,DB: B. Ver las entregas detrás del porcentaje (detalle de KPI, ABC-512)
    L->>W: Ver entregas
    W->>D: Navegar a /logistica/kpis/ENTREGAS_A_TIEMPO?desde&hasta
    D->>F: AREAS_KPI.logistica.detalle = obtenerDetalleKpiLogistica(ENTREGAS_A_TIEMPO, { desde, hasta })
    F->>G: GET /api/logistica/dashboard/kpis/ENTREGAS_A_TIEMPO/detalle?desde&hasta
    G->>C: GET /dashboard/kpis/ENTREGAS_A_TIEMPO/detalle
    C->>S: obtenerDetalleKpi(ENTREGAS_A_TIEMPO, filtro)
    S->>DB: consultarEntregasRealizadas(fechaDesde, fechaHasta)
    DB-->>S: Las mismas filas que usa el widget
    S->>S: valor = calcularEntregasATiempo(filas).porcentaje
    S-->>C: valor y registros (ruta, destino, fecha programada, hora real, a_tiempo)
    C-->>F: HTTP 200
    F-->>D: valor y registros
    D-->>L: Tabla de entregas con resultado "A tiempo" o "Tarde"
    end
```

## 5. Pruebas que respaldan el diagrama

- `services/logistica-service/src/dashboard/dashboard.service.spec.ts`, bloque
  **ABC-482**: casos a tiempo y tarde, todas tarde, redondeo, sin datos, comparación
  en hora de Bolivia, filtro de periodo (cerrado y abierto), rango invertido y valor
  igual en dashboard, detalle y semáforo.
- `services/logistica-service/src/dashboard/dashboard.ranking.integracion.spec.ts`:
  el mismo cálculo con PostgreSQL real (`RUN_DB_INTEGRATION=true`).

## 6. Exportación

Desde `docs/diagramas/sprint-4/secuencia`, con `mermaid-cli` (mismo procedimiento
que `docs/diagramas/sprint-3/README.md`):

```powershell
npx @mermaid-js/mermaid-cli -i kpi-entregas-a-tiempo.mmd -o kpi-entregas-a-tiempo.png -b white -s 2
```
