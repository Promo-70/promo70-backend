# Recepción de mercancía (SE-07)

El módulo `src/inventory/` agrega `InventoryService`, que es el único lugar donde cambian las existencias, y `ReceivingService`, que registra las recepciones apoyándose en él.

## Existencias

- `InventoryService.receive(tx, entradas)` suma en StockQuant (producto, ubicación, lote, condición).
  - Si la fila no existe, la crea.
  - Como `quant_unico` admite dos filas con lote NULL, la creación se protege con un bloqueo por clave.
  - Si hay lote, también suma en `Lot.qty`.
  - Después recalcula los totales de cada producto tocado, en la misma transacción.
- Totales de Product:
  - `qtyAvailable`: existencias AVAILABLE en ubicaciones vendibles.
  - `qtyReserved`: lo reservado de esas mismas existencias.
  - `qtyInCustody`: existencias IN_CUSTODY.
  - `qtyDamaged`: existencias DAMAGED.
- Los bloqueos siempre se toman en el mismo orden, así dos recepciones de los mismos productos no se trancan entre sí.

## Recepción contra orden de compra

1. La orden debe estar APPROVED o PARTIALLY_RECEIVED; si no, la respuesta es `CONFLICT`. La orden se bloquea mientras dura la recepción, así dos recepciones de la misma orden se hacen una después de la otra.
2. Cada línea indica producto, cantidad (mayor que 0, hasta 3 decimales), condición (AVAILABLE por defecto), ubicación (por defecto `destLocationId`), lote opcional y `scannedByCamera`.
3. **Ubicación según la condición:**
   - AVAILABLE va a una ubicación INTERNAL vendible.
   - DAMAGED va a una ubicación DAMAGED.
   - IN_CUSTODY va a una ubicación CUSTODY.
   - Todas las ubicaciones de una recepción deben ser del mismo almacén.
4. **No se recibe más de lo pendiente:** el error es `VAL-001` en `doneQty`. Por confirmar con negocio si se permiten excedentes.
5. **Qué se crea:**
   - un StockPicking INCOMING_PURCHASE (`REC-000001`, motivo PURCHASE_IN), con origen en la ubicación virtual de proveedores del almacén;
   - un StockMove por producto, con lo esperado, lo recibido y el costo de la línea;
   - un StockMoveLine por cada combinación de condición y ubicación.
6. **Qué se actualiza:**
   - se suma a `PurchaseLine.receivedQty`;
   - se mueven las existencias;
   - se crea un StockLayer con el costo unitario para las unidades vendibles;
   - la orden pasa a PARTIALLY_RECEIVED, o a RECEIVED cuando todas las líneas se completan.
7. **Respuesta:** la recepción y, por línea, lo ordenado, lo recibido antes, lo recibido ahora, el faltante y el excedente.
8. **Auditoría:** se registra CREATE de StockPicking en la misma transacción.

`Product.costUsd` no se modifica. Queda por definir con negocio si se recalcula el costo promedio.

## Devolución por garantía

- Se hace contra un WarrantyClaim. Si el expediente está REJECTED o RESOLVED, la respuesta es `CONFLICT`.
- Solo se acepta el producto del expediente, y entre todas las devoluciones no se puede pasar de `claimedQty`.
- Las unidades quedan IN_CUSTODY (por defecto) o DAMAGED, en una ubicación CUSTODY o DAMAGED. Nunca suman a lo vendible.
- Se crea un StockPicking INCOMING_RETURN (`DEV-000001`, motivo WARRANTY_CUSTODY), con origen en la ubicación virtual de clientes. No se crea StockLayer.
- Cuando, sumando todas las devoluciones del expediente, se recibieron todas las unidades reclamadas, el expediente pasa de UNDER_REVIEW a IN_CUSTODY (auditado), igual que con `receiveWarrantyItem` (SC-02). Con una recepción parcial sigue en UNDER_REVIEW. La evaluación y la decisión son de postventa (`docs/postventa.md`).
- Las salidas por reclamo (pieza rechazada devuelta al cliente o pieza de reemplazo) usan StockPicking OUTGOING_WARRANTY, motivos WARRANTY_RETURN y WARRANTY_REPLACEMENT; la baja de la pieza aprobada a DAMAGED es un INTERNAL_TRANSFER con motivo WARRANTY_SCRAP.

## Otros detalles

- **Números:** salen de la secuencia `stock_picking_number_seq` (migración `20261220200000_secuencia_picking`).
- **Datos de referencia:** las ubicaciones virtuales (`<almacén>-PROV`, `<almacén>-CLI`) y los motivos PURCHASE_IN y WARRANTY_CUSTODY se crean la primera vez que se usan.
- **Idempotencia:** el `publicId` de la recepción es la clave. Un reintento devuelve la misma recepción y no vuelve a sumar.
- **CRUD genérico:** se quitó el de StockPicking, StockMove, StockMoveLine, StockQuant y StockLayer. Lot conserva el suyo, porque esta tarea no agrega otra forma de crear lotes.
- **Permisos:** `inventory.receipt.read` e `inventory.receipt.create`, que ALMACENISTA y GERENTE tienen por `inventory.*`.
