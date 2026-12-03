# Datos locales para revisar Sprint 4

Esta carga prepara datos historicos sinteticos en las bases locales que ya usan los contenedores. No exige reconstruir imagenes ni instalar Node en Windows. Ejecuta `Cargar-Datos-QA.ps1` con el sistema encendido y ambos archivos Compose usados en nuestro arranque. Usa los identificadores de cuentas activas de Produccion y Logistica para las relaciones. El historial identifica los registros como sinteticos: no acredita trabajo realizado por esos usuarios.

## Ejecucion

Desde la raiz de tu clon del repositorio, en PowerShell:

```powershell
.\scripts\qa\sprint4\Cargar-Datos-QA.ps1
```

La ruta se detecta desde la ubicacion del script: funciona con cualquier nombre de usuario y carpeta del clon. Si ejecutas una copia fuera del repositorio, puedes indicar `-ProyectoRuta 'C:\ruta\taller_sis'`.

Si aparece **Faltan usuarios activos**, puedes crearlos desde Administracion -> Usuarios, o solicitar las tres cuentas locales QA con:

```powershell
.\scripts\qa\sprint4\Cargar-Datos-QA.ps1 -CrearUsuariosQa
```

Esta opcion crea `produccion.qa@taller.test`, `logistica.qa@taller.test` y `supervisor.qa@taller.test` con los roles existentes correspondientes. **Cada cuenta nueva recibe una clave aleatoria que se muestra solo al crearla**: guardala en tu equipo para iniciar sesion. Las claves no se escriben en el reporte ni en Git. Si la cuenta ya existe, conserva su clave y su rol; si esta inactiva o tiene otro rol, el cargador se detiene sin reactivarla ni cambiarla. No crea permisos nuevos ni cambia la matriz de roles. Las creaciones quedan en la auditoria con origen `seed:qa-sprint4`.

Si aparece otro error, conserva el texto `QA_ERROR`. No borres volumenes ni reconstruyas imagenes para esta carga. Si Produccion termina y Logistica falla, puedes repetir: conserva los registros ya creados. La carga se realiza en una transaccion por area y bloquea cargas simultaneas. No restaura ni reinicia los escenarios que hayas modificado desde la interfaz.

Se agregan registros `QA4-` y recursos de prueba a las copias locales existentes; se conserva el contenido previo. No borra datos de negocio ni cambia metas. Sin `-CrearUsuariosQa`, Auth se consulta en modo de solo lectura. Los mensajes de GCP vacio son advertencias del Compose base, no una solicitud de credenciales. El cargador exige Pub/Sub desactivado y una conexion local. No conecta con los ERP.

## Que queda preparado

- 14 ordenes finalizadas en siete de las ocho semanas anteriores, con avances, conformes, defectos, lotes, consumos y perdidas. Una semana se deja vacia deliberadamente.
- 1 orden `QA4-ACTIVA` en produccion, con avance y consumo, para registrar calidad, crear un lote y finalizar desde la pantalla.
- 5 demandas: dos planificables, una recibida no planificable, una con cumplimiento parcial y una vinculada a la orden activa.
- 14 rutas completadas con 28 entregas puntuales/tardias, solicitudes, boletas, carga y diferentes tipos de incidencias.
- 1 ruta despachada con entrega pendiente y fecha vencida, para registrar la entrega o reprogramarla.
- 3 choferes y 3 vehiculos de prueba con capacidad conocida. Copias de recursos para las fechas de las rutas y desde hoy hasta siete dias despues, para usar la pantalla de reprogramacion.

Recarga el navegador con **Ctrl+F5**. Usa **Ultimos 90 dias**, el rango personalizado indicado por el script o **12 semanas** en tendencias. El script conserva la fecha del primer escenario: repetirlo dias despues no mueve ni duplica las ordenes historicas.

## Cifras para contrastar

El script imprime el rango de la ultima semana completa. Si se ejecuta por primera vez el 3 de diciembre de 2026, es **23/11/2026 a 29/11/2026**.

| Area | KPI | Valor de los registros QA de esa semana |
|---|---|---:|
| Produccion | Cumplimiento de fecha | 50 % (1 de 2 ordenes) |
| Produccion | Tiempo de ciclo | 3 horas (2 y 4 horas) |
| Produccion | FPY | 85 % (170 conformes de 200 evaluadas) |
| Produccion | Merma | 10 % (20 kg perdidos de 200 kg consumidos) |
| Logistica | Entregas a tiempo | 75 % (3 de 4) |
| Logistica | Tiempo de atencion | 12 horas (6, 6, 6 y 30 horas) |
| Logistica | Incidencias | 75 por 100 paradas (3 incidencias / 4 paradas) |
| Logistica | Uso de capacidad | 60 % (promedio de 80 % y 40 %) |

Si tu base ya contiene registros de esas fechas, los dashboards los incluyen tambien: **los valores globales pueden variar**. Al terminar, el cargador consulta los calculos reales del servicio y muestra los valores observados para TU base; se guardan ademas en `Resultado-QA.json`, con los identificadores de ordenes y rutas. Usa el detalle para localizar las filas QA4. La carga no fuerza cifras en el frontend.

En la semana anterior, los registros QA producen 100 % de cumplimiento, 2 horas de ciclo, 95 % FPY, 3 % merma; y en Logistica, 100 % puntualidad, 6 horas de atencion, 25 incidencias por 100 paradas y 80 % capacidad. Sirve para comprobar las flechas de comparacion y la grafica semanal.

## Recorrido recomendado

| HU | Prueba desde la interfaz |
|---|---|
| 412 | Produccion -> Demandas -> Planificables: crear orden de `QA4-CREAR-ORDEN`; contrastar producto, 100 kg y fecha. Probar `QA4-MULTIPRODUCTO` (dos productos, una orden por producto). `QA4-RECIBIDA-NO-PLANIFICABLE` no debe ser planificable. |
| 413 | Supervisor -> Demandas -> `QA4-PARCIAL-45` -> Ver cumplimiento: 90 kg en lotes de 200 kg pedidos = 45 %. |
| 416-419 | Dashboard Produccion: aplicar el periodo impreso y contrastar los cuatro KPI con el detalle. En merma, el aceite sin consumo debe verse separado y excluido. |
| 414 | Logistica -> ruta pendiente cuyo ID imprime el script: registrar entrega, proporcionar motivo si corresponde y comprobar hora/autor/diferencia tras recargar. |
| 415 | Logistica -> Entregas en riesgo: localizar la ruta pendiente, abrirla y reprogramar a una fecha entre hoy y siete dias despues. Si quieres probar entrega y reprogramacion sobre la misma ruta, reprograma primero y entrega despues. |
| 420-423 | Dashboard Logistica: aplicar el periodo impreso y contrastar los cuatro KPI y sus detalles. |
| 424 | Supervisor -> Metas de KPI: guardar, recargar y comprobar semaforos en ambos dashboards. La carga conserva tus metas actuales. |
| 425 | Con un KPI calculable y meta adecuada, provocar rojo y actualizar el dashboard. Ver aviso, abrir detalle, marcar leido y actualizar para comprobar que no se duplica. |
| 426 | En ambos dashboards, comparar la semana impresa con la inmediatamente anterior, con la misma duracion. |
| 427 | Abrir Tendencia, elegir 12 semanas y cambiar KPI. Comprobar puntos, linea de meta si esta configurada y la semana vacia. Otros registros previos pueden llenar el hueco de QA. |
| 428 | Abrir detalle de cada indicador y seguir enlaces a orden/ruta. Mantener el periodo y contrastar las filas. |
| 429 | Exportar PDF y Excel desde ambos dashboards con el mismo periodo y abrir los cuatro archivos. |
| 430 | Dashboard Logistica -> Por chofer / Por vehiculo: comparar los recursos QA4-1 y QA4-2 y abrir sus detalles; QA4-3 queda sin datos en el periodo historico elegido. |
| 410-411 | Abrir `QA4-ACTIVA`: registrar 100 conformes, crear un lote de 100 kg con codigo nuevo y finalizar (segun el flujo permitido). Comprobar eventos/avisos pendientes que genere realmente el sistema. Con Pub/Sub desactivado no se acredita publicacion ni recepcion externa. |

Los registros historicos se cargan directamente para preparar el escenario: **no prueban por si solos los botones, validaciones ni publicaciones**. Las HU se aceptan tras ejecutar sus acciones y contrastar el resultado. No se crean eventos ficticios publicados ni se modifica Jira. Para 410/411 queda la prueba con emulador o suscripcion autorizada.

## Verificacion del paquete

Probado sobre PostgreSQL 15 con las migraciones reales de ambas areas y los calculos reales de `DashboardService`: ocho KPI, detalles, tendencias, ranking, cumplimiento parcial, repeticion sin duplicados y rollback ante error. Auth se verifico con sus migraciones reales: tres cuentas/roles, claves bcrypt generadas, auditoria sin claves, cuentas previas conservadas y rechazo de cuentas inactivas sin reactivarlas. El comando PowerShell debe ejecutarse en tu PC para comprobar el recorrido Docker/Windows; no se afirma haber cargado aun tu base.
