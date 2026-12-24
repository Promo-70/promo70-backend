# Compras: sugerencias de reposición y órdenes de compra (SE-05)

El módulo `src/purchasing/` agrega la lógica de compras sobre el modelo existente: RepositionRule, Purchase, PurchaseLine, StockQuant y Partner.

## Sugerencias de reposición

- Se consideran las reglas activas de productos activos.
- **Existencias disponibles:** suma de `qty_on_hand - qty_reserved` de StockQuant con `condition = AVAILABLE`, en las ubicaciones `is_sellable` del almacén de la regla.
- **Pendiente por recibir:** suma de `ordered_qty - received_qty` en órdenes APPROVED y PARTIALLY_RECEIVED. Las órdenes no tienen almacén, así que el pendiente se cuenta por producto.
- **Cuándo aparece:** cuando las existencias disponibles están por debajo de `min_qty` (punto de pedido).
- **Cantidad sugerida:** `max_qty - (disponible + pendiente)`, a 3 decimales. Si el pendiente ya cubre la diferencia, no aparece.
- **Rotación:** `rotation_index` tal como está en la regla. Por confirmar con negocio: quién lo recalcula y cada cuánto.
- Todo se calcula con una sola consulta.

## Órdenes de compra

- `issuePurchaseOrder` crea la orden en `PENDING_APPROVAL` y **no mueve existencias**. La aprobación es SE-06 y la recepción, SE-07.
- **Proveedor:** debe ser un Partner activo de tipo SUPPLIER o BOTH. **Productos:** activos y sin repetir. **Cantidades:** mayores que 0, con hasta 3 decimales. **Costo unitario:** en USD, con hasta 2 decimales.
- **Totales:** cada subtotal es `cantidad × costo` a 2 decimales, y el total es la suma exacta de los subtotales. El IVA de compras todavía no se calcula (0): queda por definir con negocio.
- **Moneda:** si no es USD, la orden guarda la tasa vigente (`RateService.current()`). Sin tasa, se rechaza.
- **Número de orden:** sale de la secuencia `purchase_order_number_seq` (migración `20261220190000_secuencia_orden_compra`), con formato `OC-000001`. No se lee un máximo, así que dos órdenes simultáneas no repiten número.
- **Idempotencia:** el mismo `publicId` devuelve la orden ya creada; el mismo `publicId` con otros datos es `CONFLICT`.
- **Auditoría:** la orden se audita (CREATE, Purchase) en la misma transacción.
- **Aviso al aprobador:** se envía después de guardar, con `PurchaseNotifier` y el servicio de notificaciones (PL-18, `docs/notificaciones.md`): a quienes tienen `purchasing.order.approve`; si el total supera `PURCHASE_APPROVAL_LIMIT_USD`, solo a quienes además tienen `purchasing.order.approve.unlimited`. Si el aviso falla, la orden se conserva.
- **CRUD genérico:** se quitó el de Purchase y PurchaseLine. RepositionRule conserva el suyo, porque esta tarea no agrega otra forma de configurar las reglas.
- El costo unitario de las líneas se muestra como `null` a quien no tiene `pricing.cost.read`.

## Proveedores

- `suppliers` lista los Partner activos de tipo SUPPLIER o BOTH.
- `updateSupplierTerms` cambia `supplier_lead_time_days` (0 a 365) y `supplier_conditions`, con auditoría.

## Permisos

| Permiso | GERENTE | ALMACENISTA |
|---|---|---|
| `purchasing.suggestion.read` | sí | sí |
| `purchasing.order.read` | sí | sí |
| `purchasing.supplier.read` | sí | sí |
| `purchasing.order.create` | sí | no |
| `purchasing.supplier.update` | sí | no |

Por confirmar con negocio: si ALMACENISTA puede emitir órdenes.

## Aprobación de órdenes (SE-06)

- `pendingPurchaseOrders` lista las órdenes PENDING_APPROVAL. `purchaseOrder(publicId)` trae el campo `history`: creación y decisiones, tomadas del AuditLog, de la más antigua a la más reciente.
- `approvePurchaseOrder(publicId, reason)` pasa la orden a APPROVED y guarda revisor, fecha y motivo. El motivo es obligatorio (RN-18): sin él, `VAL-001` en `reason`.
- `rejectPurchaseOrder(publicId, reason)` la pasa a REJECTED. El motivo es obligatorio: sin él, `VAL-001` en `reason`.
- **Solo se decide una vez.** El cambio se hace con `updateMany ... WHERE status = 'PENDING_APPROVAL'`. Si dos personas deciden al mismo tiempo, la segunda recibe `CONFLICT`, igual que cuando la orden ya no está pendiente.
- **Auditoría:** se registra APPROVE o REJECT, con el estado anterior y el nuevo y el motivo, en la misma transacción.
- **Aviso:** se avisa a quien emitió la orden por medio de `PurchaseNotifier.decided`, con el tipo `APPROVAL_DECISION` (PL-18). Si el aviso falla, la decisión se conserva.
- **Autoridad por monto:**
  - El parámetro `PURCHASE_APPROVAL_LIMIT_USD` vale 0 por defecto, que significa sin límite. No se inventaron montos.
  - Con un límite mayor que 0, una orden de total superior exige `purchasing.order.approve.unlimited`. Sin ese permiso responde `FORBIDDEN` con `extensions.field = totalUsd`.
  - Rechazar no tiene límite.
- **Permisos:** `purchasing.order.approve` y `purchasing.order.approve.unlimited` son de GERENTE (por `purchasing.*`); ADMIN los tiene por `*`.

Por confirmar con negocio:
- montos y roles de cada tramo;
- si quien emitió una orden puede aprobarla (hoy se permite);
- si el estado anterior debe guardarse también en la tabla Purchase (hoy queda solo en AuditLog).
