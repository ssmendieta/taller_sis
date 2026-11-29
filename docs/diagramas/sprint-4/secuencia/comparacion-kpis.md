# ABC-506 — Secuencia de comparación de KPI

Responsable: Andrea Narváez. Fecha: 29 de noviembre de 2026.

Representa el recorrido implementado en ABC-504, ABC-505 y ABC-528. `area` es `produccion` o `logistica`; no es una tercera API. El servicio del área incluye su controlador, guard y `DashboardService`. El frontend accede por el API Gateway existente.

- Producción exige `ordenes.consultar`; Logística, `logistica.rutas.consultar`.
- El backend calcula el periodo anterior inmediatamente contiguo, de igual duración inclusiva, cuando recibe ambas fechas. En todo el historial o con un extremo abierto no se presenta comparación.
- Valor, meta y semáforo corresponden al mismo rango. La diferencia absoluta de un porcentaje se muestra en puntos porcentuales; el cambio relativo se presenta aparte. El frontend consume los valores y el sentido de ABC-504.
- `null` significa sin datos; un anterior cero impide el porcentaje relativo, pero no elimina el cambio absoluto. La mejora puede coexistir con un semáforo rojo si todavía no se alcanza la meta.
- El detalle conserva las fechas. Ocultar la comparación no inicia otra petición. Durante una consulta no se muestran los números del rango anterior.
- Los avisos globales mantienen la regla del backend: se evalúan en la consulta sin periodo. Filtrar y comparar no genera avisos históricos.

![Secuencia de comparación](comparacion-kpis.png)

Fuente editable: [comparacion-kpis.mmd](comparacion-kpis.mmd). El PNG se genera leyendo ese mismo subconjunto Mermaid, sin navegador:

```bash
python3 scripts/diagramas/renderizar_secuencia.py docs/diagramas/sprint-4/secuencia/comparacion-kpis.mmd --titulo "ABC-506 - Comparacion de KPI por periodo"
```

El renderizador requiere matplotlib; no es una dependencia de ejecución del sistema. Los bloques Mermaid también se pueden visualizar con un visor compatible.

| Elemento | Código |
|---|---|
| Clientes con desde/hasta | `frontend/src/services/dashboardService.js`, `dashboardLogisticaService.js` |
| Tarjetas, selector y control de respuestas antiguas | `frontend/src/components/kpis/TarjetasKpi.jsx` |
| Variación, flechas y unidades | `frontend/src/components/kpis/ComparacionKpi.jsx` |
| Consulta y periodo anterior | `services/{produccion,logistica}-service/src/dashboard/dashboard.service.ts`, `periodo-anterior.ts` |
| Permisos y validación | `services/{produccion,logistica}-service/src/dashboard/dashboard.controller.ts` |
| Detalle con rango | `frontend/src/pages/DetalleKpiPage.jsx` |
