# ABC-518 — Secuencia de exportación de KPI

Responsable: Andrea Narváez. Fecha: 1 de diciembre de 2026 (America/La_Paz).

El recorrido representa la preparación ABC-516 y la descarga implementada por ABC-517. `area` se sustituye por `produccion` o `logistica`. La API del área agrupa el gateway existente, el controlador, el guard y el servicio; no introduce otro servicio.

- Desde `TarjetasKpi` se selecciona PDF o Excel con el mismo periodo de esas tarjetas. Los otros widgets conservan sus propios filtros. Los botones se bloquean mientras se genera un archivo y se habilitan al terminar o fallar.
- El cliente envía una sola petición autenticada a `/api/{area}/dashboard/kpis/exportacion/{pdf|xlsx}`. La ruta `/exportacion/datos` sigue disponible como contrato JSON, pero el navegador no la consulta antes de descargar.
- Producción requiere `ordenes.consultar`; Logística requiere `logistica.rutas.consultar`. El controlador valida formato y fechas. Sin sesión devuelve 401, sin permiso 403 y ante parámetros inválidos 400.
- `obtenerDatosExportacion` reutiliza los cálculos y metas del tablero para cuatro KPI por área. Con ambos extremos calcula la comparación con el periodo anterior de igual duración. Es una consulta de lectura: no genera avisos ni modifica su estado.
- `prepararExportacionKpis` entrega periodo, generación, valor, unidad, meta, semáforo, sentido y variaciones. Se conservan cero y null; una diferencia de porcentajes usa puntos porcentuales.
- `exportarKpis` aplica la plantilla y los exportadores de reportes existentes. Producción usa `PdfExportador.generarKpis` y `ExcelExportador.generarKpis`; Logística adapta los datos a secciones para `generarPdf` y `generarExcel`. PDFKit y ExcelJS producen los archivos.
- El controlador devuelve `StreamableFile` con MIME, `Content-Disposition` y `Cache-Control: no-store`. El cliente comprueba tipo y contenido no vacío, crea un enlace al Blob, descarga, retira el enlace y revoca la URL. Los errores se muestran sin descargar JSON como si fuera un archivo.

![Secuencia de exportación de KPI](exportacion-kpis.png)

Fuente: [exportacion-kpis.mmd](exportacion-kpis.mmd). Regenerar:

```bash
python3 scripts/diagramas/renderizar_secuencia.py docs/diagramas/sprint-4/secuencia/exportacion-kpis.mmd --titulo "ABC-518 - Exportacion de KPI a PDF y Excel"
```

| Parte del recorrido | Archivo |
|---|---|
| Botones y periodo | `frontend/src/components/kpis/TarjetasKpi.jsx` |
| Despacho por área | `frontend/src/services/kpis.js`, `reportesProduccionService.js`, `reportesLogisticosService.js` |
| Petición, validación y Blob | `frontend/src/services/descargaKpis.js` |
| Endpoint, guard y fechas | `services/{produccion,logistica}-service/src/dashboard/dashboard.controller.ts` |
| Cálculos de lectura y contrato | `services/{produccion,logistica}-service/src/dashboard/dashboard.service.ts`, `exportacion-kpis.ts` |
| Plantilla y archivos | `services/{produccion,logistica}-service/src/reportes/exportadores/exportacion-kpis.exportador.ts`, `plantilla-kpis.ts` |
| Verificación de cliente | `frontend/scripts/exportar-kpis.test.mjs` |
| HTTP, permisos, MIME y firma de archivo | `services/{produccion,logistica}-service/src/dashboard/dashboard.exportacion-abc517.http.spec.ts` |
