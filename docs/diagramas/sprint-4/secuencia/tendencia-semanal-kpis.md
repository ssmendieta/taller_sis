# ABC-510 — Secuencia de tendencia semanal de KPI

Responsable: Andrea Narváez. Fecha: 29 de noviembre de 2026.

El diagrama representa ABC-508 (serie real) y ABC-509 (página, gráfico y tabla). `area` se sustituye por `produccion` o `logistica`. El servicio incluye controlador, guard y servicio del área; el frontend accede por el gateway existente.

- Desde una tarjeta se abre `/{area}/kpis/:kpi/tendencia`; si hay un final de periodo seleccionado se conserva como referencia. La dirección guarda también la cantidad de semanas.
- La ruta y API exigen `ordenes.consultar` en Producción o `logistica.rutas.consultar` en Logística.
- Se consultan en paralelo serie y metas. La serie contiene `kpi`, `unidad`, `semanas` y `puntos`; cada punto tiene `semana`, `desde`, `hasta`, `valor`. La meta es la **actual**, no una reconstrucción histórica.
- ABC-508 genera semanas UTC de lunes a domingo, incluida la semana que contiene la referencia. El rango permite de 1 a 52 semanas; el valor inicial es 8. La semana actual puede estar incompleta.
- Un `null` corta el segmento; cero sigue siendo un punto. La tabla conserva ambos casos y enlaza al detalle con las fechas exactas. No se interpola ni se calcula otra fórmula en el navegador.
- Se retira el gráfico anterior mientras carga, se descartan respuestas antiguas y se permite reintentar errores. Un KPI inexistente informa 404 y ofrece volver al tablero. Sin meta no se dibuja objetivo; sin datos se informa explícitamente.
- La serie de merma consume el cálculo de ABC-474 cuando hay consumo comparable; sin datos mantiene `null`. La tasa de incidencias representa el cálculo vigente por 100 paradas; el diagrama no da por terminadas ABC-486/532 ni la validación ajena ABC-529.

![Secuencia de tendencia semanal](tendencia-semanal-kpis.png)

Fuente: [tendencia-semanal-kpis.mmd](tendencia-semanal-kpis.mmd). Reproducir el PNG con Python y matplotlib:

```bash
python3 scripts/diagramas/renderizar_secuencia.py docs/diagramas/sprint-4/secuencia/tendencia-semanal-kpis.mmd --titulo "ABC-510 - Tendencia semanal de KPI"
```

| Elemento | Código |
|---|---|
| Rutas protegidas | `frontend/src/routes/AppRoutes.jsx` |
| Filtros y coordinación de consultas | `frontend/src/pages/TendenciaKpiPage.jsx` |
| Gráfico, huecos, meta actual y tabla | `frontend/src/components/kpis/GraficoTendenciaKpi.jsx` |
| Clientes por área | `frontend/src/services/dashboardService.js`, `dashboardLogisticaService.js`, `kpis.js` |
| Endpoint y generación de semanas | `services/{produccion,logistica}-service/src/dashboard/dashboard.controller.ts`, `dashboard.service.ts`, `serie-semanal.ts` |
| Pruebas de interfaz | `frontend/scripts/tendencia-kpi.test.mjs` |
| HTTP con cálculo y PostgreSQL | `services/logistica-service/src/dashboard/dashboard.comparacion-tendencia-abc509.integracion.spec.ts` |
