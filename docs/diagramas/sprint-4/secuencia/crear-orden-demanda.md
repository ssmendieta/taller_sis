# ABC-447: secuencia de creación de una orden desde una demanda planificable

Diagrama de secuencia de la creación de una orden de producción heredando los datos de una demanda planificable. Corresponde a la subtarea **ABC-447** de la historia **ABC-412**, elaborada junto con **ABC-444** (endpoint `POST /ordenes/desde-demanda/:demandaId`) y **ABC-445** (evitar órdenes duplicadas y actualizar el estado en planificables).

---

## 1. Alcance

- **Incluido:** petición desde `DemandasPage` / `TablaDemandas` hacia `POST /api/produccion/ordenes/desde-demanda/:demandaId`, validación de permisos (`ordenes.crear`), lectura de la demanda e ítems, búsqueda de receta activa por `producto_codigo`, bloqueo pesimista (`FOR UPDATE`) para prevenir duplicados concurrentes y persistencia de la orden vinculada (`demanda_id`).
- **No incluido:** consulta de cumplimiento por demanda (ver `docs/diagramas/sprint-4/clases/demanda-orden.md`, **ABC-451**).

---

## 2. Diagrama

![Diagrama de secuencia de creación de orden desde demanda](./crear-orden-demanda.png)

```mermaid
sequenceDiagram
    autonumber
    actor E as Encargado de Producción
    participant UI as DemandasPage / TablaDemandas
    participant F as ordenesService.js (frontend)
    participant G as API Gateway
    participant A as auth-service
    participant C as OrdenesController
    participant S as OrdenesService
    participant DS as DemandaService
    participant RS as RecetasService
    participant DB as produccion_db (PostgreSQL)

    rect rgb(240, 240, 240)
    Note over E,DB: A. Crear orden desde una demanda planificable (POST /ordenes/desde-demanda/:demandaId)
    E->>UI: Selecciona demanda planificable y pulsa "Crear orden"
    UI->>F: crearOrdenDesdeDemanda(demandaId, dto)
    F->>G: POST /api/produccion/ordenes/desde-demanda/:demandaId
    G->>C: POST /ordenes/desde-demanda/:demandaId
    C->>A: GET /me con el token Bearer
    A-->>C: Identidad y permisos
    Note over C: Exige el permiso ordenes.crear
    alt Sin token o sesión inválida
        C-->>F: 401 Unauthorized
    else Sin permiso ordenes.crear
        C-->>F: 403 Forbidden
    else Permiso válido
        C->>S: crearDesdeDemanda(demandaId, dto, usuarioAutenticado)
        S->>S: validarResponsable() y formato numérico de demandaId
        S->>DS: obtenerParaOrden(demandaId)
        DS->>DB: SELECT demanda e items
        DB-->>DS: Datos de demanda e items
        alt Demanda no existe
            DS-->>F: 404 Not Found
        else Demanda sin items o producto no coincide
            S-->>F: 400 / 404
        else Datos válidos
            S->>S: validarCantidad(item.cantidad) y validarFechaProgramada(demanda.fechaRequerida)
            S->>RS: findActivaPorProductoCodigo(item.productoCodigo)
            RS->>DB: SELECT receta activa
            DB-->>RS: Receta activa
            S->>DB: BEGIN TRANSACTION
            S->>DB: SELECT id FROM demandas WHERE id = $1 FOR UPDATE
            S->>DB: SELECT orden existente (demanda_id, producto_codigo, estado <> 'CANCELADA')
            alt Ya existe orden activa para esa demanda y producto (ABC-445 / ABC-446)
                S->>DB: ROLLBACK
                S-->>F: 409 Conflict (ordenId existente)
            else Sin duplicado
                S->>DB: INSERT INTO ordenes_produccion (demanda_id, receta_id, cantidad, fecha_programada, responsable_id, ...)
                S->>DB: COMMIT
                S-->>C: OrdenProduccion creada
                C-->>F: 201 Created (OrdenProduccion)
                F-->>UI: Actualiza lista / saca demanda planificable
            end
        end
    end
    end
```

---

## 3. Referencias de código

- **Controlador:** `services/produccion-service/src/ordenes/ordenes.controller.ts` (`crearDesdeDemanda`)
- **Servicio:** `services/produccion-service/src/ordenes/ordenes.service.ts` (`crearDesdeDemanda` y `persistirOrden`)
- **Frontend:** `frontend/src/services/ordenesService.js` y `frontend/src/pages/DemandasPage.jsx`
