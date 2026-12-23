# Sincronización offline (PL-01)

El módulo `src/sync/` recibe las operaciones que la app móvil hizo sin conexión, las aplica una sola vez y deja en revisión las que chocan con el estado actual del servidor.

## Operaciones aceptadas

| Tipo | Estado | Permiso además de `sync.operation.submit` |
| --- | --- | --- |
| `RECEIPT` | Se aplica con `ReceivingService.receivePurchaseInTx` (SE-07) | `inventory.receipt.create`, el mismo de `receivePurchase` |
| `QUICK_ORDER` | **Pendiente**: se valida y se revisa si choca, y queda PENDING sin aplicar | `sales.order.create`, el mismo de `createCounterOrder` |
| `INVENTORY_COUNT` | **Pendiente**: se valida y se revisa si choca, y queda PENDING sin aplicar | `inventory.stockInventoryCount.create` |

Como pide PL-01, mientras no exista el servicio de dominio el manejador devuelve PENDING sin escribir nada (no hay implementaciones a medias ni escrituras directas en tablas):

- `QUICK_ORDER`: pendiente del pedido rápido de GC. Falta decidir si va contra las ventas de mostrador (`CounterOrdersService`: crear, registrar pagos y confirmar, idempotente por `publicId`) o contra los pedidos (GC-05).
- `INVENTORY_COUNT`: pendiente de la aprobación de conteos (SE-08); en Dev todavía no hay servicio de conteo.
- Cuando existan, falta también un proceso que aplique las operaciones que quedaron PENDING (hoy nadie las retoma).

## `syncOperations(input)`

1. El lote trae `deviceId` y hasta `SYNC_MAX_BATCH` operaciones (100 por defecto).
2. Cada operación se revisa por separado antes de tocar la base de datos. Si falla, vuelve con `status: REJECTED` y `error { code message field reason }`, no se guarda, y el resto del lote sigue:
   - `publicId` que no es UUID: `VAL-001` en `publicId`.
   - Tipo sin manejador: `VAL-001` en `operationType`.
   - `createdOfflineAt` más de 5 minutos en el futuro: `VAL-001` en `createdOfflineAt`. Sin esto, un dispositivo con la fecha adelantada nunca vencería el tope de horas offline.
   - Sin el permiso de la operación: `FORBIDDEN` en `operationType`. Un VENDEDOR tiene `sync.operation.submit`, pero no puede enviar una recepción.
   - Datos inválidos: `VAL-001` en el campo del payload.
3. Las operaciones válidas se procesan en orden de `createdOfflineAt` (RT-04), cada una en su propia transacción. La respuesta conserva el orden en que se enviaron.
4. Por cada operación:
   - **Reenvío** (el `publicId` ya existe): si es del mismo usuario, mismo dispositivo, mismo tipo y mismo payload (sin importar el orden de las claves), devuelve el estado guardado. Si el `publicId` es de otro usuario o los datos cambiaron, vuelve REJECTED con `CONFLICT` (`errors.sync.foreignPublicId` o `errors.transaction.idempotencyMismatch`). Una operación ya corregida por un revisor (RESOLVED_MANUALLY) acepta el payload original del dispositivo.
   - **Vencida**: más antigua que el parámetro `OFFLINE_MAX_TTL_HOURS` (72 h por defecto, ver [parametros.md](parametros.md)), queda CONFLICT_DETECTED con `OFFLINE_TTL_EXCEEDED`. Si el parámetro no existe se usa su valor inicial; cualquier otro error al leerlo hace fallar la solicitud.
   - **Choque detectado** por el handler (por ejemplo `QTY_EXCEEDS_PENDING:<productId>`): queda CONFLICT_DETECTED sin aplicar.
   - **Se aplica**: se guarda PENDING, el servicio de dominio hace su trabajo en la misma transacción y la fila pasa a APPLIED, con auditoría CREATE. Si el manejador todavía no puede aplicarla (QUICK_ORDER, INVENTORY_COUNT), la fila queda PENDING.
5. Si el servicio de dominio rechaza la operación con un error de negocio (`VAL-001`, `CONFLICT`, `NOT_FOUND`), la transacción se deshace completa y la operación se guarda CONFLICT_DETECTED con el código y los detalles del error, por ejemplo `CONFLICT {"field":"purchaseId"}`, no el mensaje traducido.
6. Los choques de escritura (P2034) y las carreras por el mismo `publicId` no se guardan como conflicto: `TransactionService` repite la operación. Si se agotan los reintentos, o hay un error inesperado, la solicitud falla; lo ya aplicado del lote queda, y el dispositivo puede reenviar todo sin duplicar.

## Revisión: `resolveSyncOperation(input)`

Requiere `sync.operation.review` y un motivo (RN-18). La fila se bloquea mientras dura la revisión, así dos revisores no resuelven la misma operación a la vez: el segundo recibe `CONFLICT` (`errors.sync.notInConflict`).

| Decisión | Efecto | Auditoría |
| --- | --- | --- |
| `ACCEPT` | Aplica el payload original | APPROVE |
| `CORRECT` | Valida y aplica `correctedPayload`, que reemplaza al guardado | UPDATE |
| `DISCARD` | No aplica nada | REJECT |

- `ACCEPT` y `CORRECT` necesitan también el permiso de la operación (`inventory.receipt.create` para RECEIPT): quien aprueba es quien ejecuta.
- Para un tipo que el servidor todavía no sabe aplicar (su manejador responde PENDING), `ACCEPT` y `CORRECT` responden `CONFLICT` (`errors.sync.notApplicable`) y la fila sigue en CONFLICT_DETECTED: nada queda RESOLVED_MANUALLY sin haberse aplicado. Solo se puede descartar.
- Si el servicio de dominio rechaza la operación, la revisión se deshace y la fila sigue en CONFLICT_DETECTED.

## Consultas

- `syncOperations(filter, skip, take)` y `syncOperation(publicId)`: con `sync.operation.read` o `sync.operation.submit`. Sin `sync.operation.review`, cada usuario ve solo sus operaciones.

## Permisos por rol

| Rol | Permisos |
| --- | --- |
| ADMIN | `*` |
| GERENTE | `sync.*` (y `inventory.*`, así que puede aplicar recepciones) |
| VENDEDOR | `sync.operation.submit` (puede enviar pedidos rápidos; sus recepciones vuelven FORBIDDEN) |
| ALMACENISTA | `sync.operation.submit` |

Los tres permisos concretos están en `EXTRA_CONCRETE_PERMISSIONS` (`src/rbac/rbac-admin.service.ts`) para que los comodines se expandan en la administración de roles.
