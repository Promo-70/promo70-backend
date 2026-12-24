# Transacciones e idempotencia (PL-05)

Base que usan las operaciones críticas (ventas, pagos, inventario, sincronización) para guardar todo o nada y no duplicar solicitudes repetidas. No expone queries ni mutations: las tareas de negocio la consumen.

| Pieza | Archivo | Para qué |
|---|---|---|
| `TransactionService.run()` | `src/common/transaction.ts` | Una transacción por operación de negocio, con reintento ante conflictos |
| `idempotent()` | `src/common/idempotency.ts` | Crear una sola vez por `publicId` del cliente |
| `takeStock()` | `src/common/stock.ts` | Sacar existencias sin dejar stock negativo |
| `findMoveOrigin()` | `src/common/stock-move-origin.ts` | Movimiento → repuesto y documento de origen |

`TransactionService` es global: viene con `PrismaModule` y se inyecta en cualquier servicio sin importar otro módulo.

## Patrón de uso

```ts
@Injectable()
export class SalesService {
  constructor(private readonly transactions: TransactionService) {}

  confirm(input: ConfirmSaleInput) {
    return this.transactions.run((tx) =>
      idempotent(input.publicId, {
        find: () => tx.sale.findUnique({ where: { publicId: input.publicId } }),
        same: (sale) => sale.totalUsd.equals(input.totalUsd) && sale.customerId === input.customerId,
        create: async () => {
          const sale = await tx.sale.create({ data: { publicId: input.publicId /* ... */ } });
          await tx.payment.createMany({ data: payments(sale, input) });
          await takeStock(tx, stockOuts(input)); // falla con INSUFFICIENT_STOCK y revierte todo
          await audit.record({ action: 'SALE_CONFIRMED', saleId: sale.id }, tx); // PL-03
          return sale;
        },
      }),
    );
  }
}
```

Reglas:

- **Una operación de negocio = un `run()`.** Dentro, todo va con `tx`; nunca `this.prisma`, que escribe fuera de la transacción.
- **Errores de negocio:** lanza un `GraphQLError` (por ejemplo `validationError(...)`). No se reintenta y revierte todo.
- **Aislamiento:** `ReadCommitted` por defecto. Pide `{ isolationLevel: 'Serializable' }` solo si la operación lee y decide sobre datos que otra puede cambiar a la vez.
- **Reintentos:** un conflicto de escritura o un deadlock (P2034, Postgres `40001`/`40P01`) se reintenta hasta `TRANSACTION_MAX_RETRIES` veces (3), con esperas de 20, 40, 80 ms… (tope 500 ms). Agotados los reintentos, la API responde `TRANSACTION_BUSY`.
- **Otros errores de base** (FK, unique, check) salen con el contrato de errores (`FOREIGN_KEY`, `CONFLICT`, `CONSTRAINT`…), sin reintento.
- **Tiempo máximo:** cada transacción tiene un límite de `TRANSACTION_TIMEOUT_MS` (10000 ms). No llames a servicios externos dentro de `run()`.

## Idempotencia por `publicId`

Tablas con `publicId` generado por el cliente: `Sale`, `Payment`, `StockPicking` y `SyncQueueLog`.

- **Primera solicitud:** crea el registro.
- **Repetición con los mismos datos** (`same()` verdadero): devuelve el registro ya creado, sin error y sin insertar nada.
- **Mismo `publicId` con otros datos:** `CONFLICT` con `details.field = "publicId"`, sin tocar el registro.
- **`publicId` que no es un UUID:** `VAL-001` `INVALID` sobre `publicId`.
- **Dos solicitudes iguales a la vez:** la segunda choca con el UNIQUE de `public_id`. Su transacción se reintenta y la relectura devuelve el registro ganador.

`idempotent()` debe ir dentro de `run()`: en Postgres, una transacción que chocó con el UNIQUE ya no puede volver a leer, y el reintento es lo que permite devolver el ganador.

### Cómo genera el cliente el `publicId`

Acordado: en `Sale`, `Payment`, `StockPicking` y `SyncQueueLog` el `publicId` lo generan **el frontend (web y back office) y la app móvil**, no el backend. El `@default(uuid(7))` del esquema queda solo para los registros que crea el propio backend.

- **Cuándo se genera:** al **armar** la operación, no al enviarla. Por ejemplo, al abrir el checkout en la web o al crear el pedido offline en el móvil.
- **Reintentos:** el mismo `publicId` se reusa en cada reintento de red y en cada sincronización. Si se genera uno nuevo por intento, la operación se duplica.
- **Formato:** UUIDv7 (RFC 9562), ordenable por tiempo. En JavaScript, `v7()` del paquete `uuid`; en Kotlin o Swift, cualquier implementación de RFC 9562.
- **Validación:** sin `publicId`, o con uno que no es UUID, la API responde `VAL-001` `INVALID` sobre `publicId`.

## Existencias sin doble salida

Reglas que ya existen en la base: `picking_salida_unica` (una salida por venta), `quant_cantidades` (`qty_on_hand >= 0` y `qty_reserved <= qty_on_hand`) y `move_una_linea`.

`takeStock(tx, lines)` aplica el patrón seguro:

- Cada quant se actualiza con **una sola sentencia que lleva la condición**: `qty_on_hand - qty_reserved >= qty`, o `qty_reserved >= qty` si consume una reserva (`fromReservation`). Nunca se lee, se calcula y se escribe por separado.
- Si la sentencia afecta 0 filas: `INSUFFICIENT_STOCK` y se revierte toda la operación.
- **Orden de bloqueo fijo:** por `productId` ascendente y luego por quant. Dos ventas que comparten productos esperan en el mismo orden y no se bloquean mutuamente.

El movimiento real de stock (pickings, moves y capas de costo) lo implementa `InventoryService` en SE-07 y SE-08, usando `takeStock()`.

## Trazabilidad del movimiento

`findMoveOrigin(db, moveId)` devuelve el movimiento, su repuesto, su picking y el documento de origen: `SALE`, `PURCHASE`, `WARRANTY_CLAIM` o `INVENTORY_COUNT`. El documento solo es `null` en traslados internos, el único tipo de picking que puede no tener documento (CHECK `picking_documento_origen`).

## Errores

| Código | Cuándo |
|---|---|
| `TRANSACTION_BUSY` | Se agotaron los reintentos ante conflictos de escritura. El cliente puede reintentar con el mismo `publicId` |
| `CONFLICT` (`details.field: "publicId"`) | El `publicId` ya se usó con datos distintos |
| `INSUFFICIENT_STOCK` (`details.productId`) | Un quant no tiene la cantidad pedida |

## Configuración

| Variable | Por defecto | Uso |
|---|---|---|
| `TRANSACTION_MAX_RETRIES` | `3` | Reintentos extra ante P2034 (entero `>= 0`) |
| `TRANSACTION_TIMEOUT_MS` | `10000` | Tiempo máximo de una transacción (entero `> 0`) |

Un valor inválido detiene la API al arrancar.

## Pruebas

- **Unitarias:**
  - `src/common/transaction.spec.ts`: reintentos, máximo, errores de negocio, rollback y configuración.
  - `src/common/idempotency.spec.ts`: crear, repetir, conflicto, carrera y UUID inválido.
- **Integración contra Dev** (`test/transaction.e2e-spec.ts`):
  - Una falla en el segundo paso no deja nada guardado.
  - 10 solicitudes en paralelo con el mismo `publicId` dejan una sola fila.
  - Dos salidas concurrentes no dejan stock negativo.
  - Un movimiento devuelve su repuesto y su documento.

## Registro de auditoría en la misma transacción

`src/common/audit.ts` define el contrato que usan las escrituras que deben dejar historial (por ahora, el catálogo de SE-03):

- **`AuditRecorder.record(actor, entry, tx)`:** inserta una fila en `AuditLog` con usuario, acción (`CREATE`, `UPDATE` o `DELETE`), entidad, `publicId`, `oldValues`, `newValues` y `traceId`, dentro de la misma transacción. Si falla, la operación completa se revierte.
- **`auditActor(user, ctx)`:** arma el actor desde el usuario autenticado. Sin usuario responde `UNAUTHENTICATED`. El `traceId` sale del header `x-request-id`, o del `traceparent` W3C, o de un UUID nuevo.
- **`lockRow(tx, tabla, id)`:** bloquea la fila (`FOR UPDATE`) antes de leer el valor anterior, para que el "antes" registrado sea el que el cambio reemplazó, aun con dos ediciones simultáneas.
- **Valores en JSON:** `bigint` y `Decimal` se guardan como texto y las fechas en ISO 8601.

La implementación actual (`PrismaAuditRecorder`, token `AUDIT_RECORDER`, registrada en `PrismaModule`) inserta directo en `AuditLog`. PL-03 la reemplaza por su `AuditService` (registro inalterable) sin cambiar a quienes la usan.

```ts
return this.transactions.run(async (tx) => {
  await lockRow(tx, 'Product', id);
  const before = await tx.product.findUnique({ where: { id } });
  const after = await tx.product.update({ where: { id }, data });
  await this.audit.record(actor, { action: 'UPDATE', entityName: 'Product', entityPublicId: after.publicId, oldValues: before, newValues: after }, tx);
  return after;
});
```

## Trabajo después del commit (`afterCommit`)

`TransactionService.afterCommit(tx, fn)` registra trabajo que no debe ocurrir dentro de la transacción, como el push de un aviso (PL-18). `fn` corre solo cuando `run()` confirmó el commit; los callbacks de un intento que se revierte o que se reintenta (conflicto de escritura, deadlock) se descartan, así un reintento no duplica el efecto. Un fallo de `fn` se registra en el log y nunca convierte en error una transacción ya confirmada. `run()` conserva su valor de retorno, reintentos, aislamiento y timeout.

Debe recibir el `tx` que entrega `run()`: con otro `tx` no hay forma de saber cuándo hace commit, y el callback se programa de inmediato (con una advertencia en el log).
