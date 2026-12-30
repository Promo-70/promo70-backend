# Ventas de mostrador (GC-03)

Venta presencial en caja: el vendedor arma la orden, el cajero cobra con uno o varios medios y confirma. Al confirmar, en una sola transacción, salen las existencias, la orden queda confirmada y se emite el comprobante interno (Invoice FC). No es facturación fiscal.

## Borrador

`createCounterOrder(input: { publicId, customerId, posSessionId, lines })` (`sales.order.create`):

- La sesión de caja (`POSSession`) debe estar `OPEN`; si no, `CONFLICT` (`errors.sales.sessionClosed`).
- Precios con la lista por defecto del cliente (GC-02), u otra compatible elegida con `priceListId` y `sales.priceList.override` (`docs/listas-precios.md`), y la tasa oficial vigente, congelados en las líneas en USD y VES. El cliente nunca envía precios ni tasa.
- La orden es una `Sale` `QUOTATION`, canal `COUNTER`, con `pos_session_id` y sin `valid_until`. El `pos_session_id` es lo que la distingue de una cotización: no aparece en `quotes`/`myQuotes` ni se puede convertir como cotización.
- Idempotente por `publicId` (mismo cliente, sesión y líneas).
- No reserva existencias.

## Pagos

`registerOrderPayment(input: { publicId, orderPublicId, paymentMethodId, amountOriginal, referenceNumber })` (`sales.payment.create`):

- El pago queda `VERIFIED` por el cajero que lo cobra (`verified_by`, `verified_at`), con `pos_session_id` de la orden.
- El equivalente en USD lo calcula el servidor: el monto si el medio es en USD; si no, monto / tasa oficial del día, 2 decimales `ROUND_HALF_UP`. El input no acepta tasa (RF-04).
- Los medios electrónicos (`requires_reference`) exigen `referenceNumber` (`VAL-001`).
- No se aceptan pagos que lleven la suma por encima del total: `VAL-001` en `payments` con `totalUsd`, `paidUsd` y `pendingUsd`. La orden se bloquea, así dos cajeros no cubren a la vez la misma parte.
- Idempotente por `publicId`.
- Solo sobre borradores: una orden confirmada responde `CONFLICT` (`errors.sales.notDraft`).

## Confirmación

`confirmCounterOrder(publicId)` (`sales.order.confirm`), en una transacción con la orden bloqueada:

1. La suma de lo aplicado por los pagos debe igualar el total al centavo. Si no: `VAL-001` en `payments` con `totalUsd`, `paidUsd`, `pendingUsd`; nada cambia (RF-02).
2. Cada línea toma unidades libres solo de las ubicaciones vendibles del **almacén del POS** (sin custodia ni dañados), en orden de producto y con los quants bloqueados. Si una no alcanza: `CONFLICT` en `lines.<i>.qty` con `productId`; nada cambia (RF-06).
3. Una sola salida `OUTGOING_SALE` (`OUT-<número>`), con movimientos hacia la ubicación de clientes del almacén y el costo `Product.cost_usd`. El índice `picking_salida_unica` es la última defensa.
4. La orden pasa a `CONFIRMED` con `confirmed_at`, y como el cliente se la lleva, `fulfillment_status = DELIVERED` con `delivered_at` y `delivered_by`.
5. Se emite el Invoice `FC-000001` (secuencia `invoice_document_number_seq`), con fecha del día en Caracas, la tasa y los totales de la orden y una línea por línea de venta. Cada línea del comprobante lleva el `tax_id` y el `tax_amount_usd` congelados en la venta, y `total_usd = subtotal_usd + tax_amount_usd`. Los `PaymentPartial` de la orden quedan ligados al comprobante.
6. Auditoría `CONFIRM` sobre `Sale`.

Confirmar de nuevo devuelve la orden sin otra salida ni otro comprobante. Si algo falla a mitad, no se descuenta stock ni se emite comprobante.

## Consultas

`salesOrders(status, skip, take)`, `salesOrder(publicId)`, `salesOrderPayments(publicId)`, `salesOrderInvoices(publicId)` (`sales.order.read`). Una venta que no es de mostrador responde `NOT_FOUND`.

## Permisos

| Rol | Permisos |
|---|---|
| VENDEDOR | `sales.order.read`, `sales.order.create` |
| CAJERO | `sales.order.read`, `sales.order.confirm`, `sales.payment.create` |
| GERENTE | todos (`sales.*`) |
| ADMIN | todos (`*`) |

`Sale`, `SaleLine`, `Payment`, `PaymentPartial`, `Invoice` e `InvoiceLine` ya no tienen CRUD genérico: se escriben solo por cotizaciones, pedidos, ventas de mostrador y (más adelante) finanzas.

## Pendiente con negocio

- Venta a crédito con límite y autorización (RF-07): no entra aquí; queda para cuentas por cobrar (AF-01).
- Vuelto: hoy no se aceptan pagos por encima del total; el cajero registra el monto exacto.
- Quitar un pago mal registrado de un borrador: no hay operación todavía.
- El costo de la salida usa `Product.cost_usd`; no consume capas FIFO.
- Impuestos: el total de la orden ya trae el impuesto de cada producto, sumado encima del precio (ver `docs/impuestos.md`). El cajero cobra ese total.
- Descuentos: todavía no se aplican.
