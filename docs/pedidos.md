# Pedidos en línea (GC-05, GC-06, GC-07)

Un pedido es una venta `CONFIRMED` con `fulfillment_status = RECEIVED`, hecha por el cliente desde la web o la app (`channel` WEB o MOBILE). No hay un estado "pendiente de pago": se lee de los pagos del pedido.

## Hacer el pedido

`placeOrder(input)` acepta una de dos formas:

- **Desde líneas:** el servidor calcula el precio con la lista del cliente (GC-02) y la tasa oficial vigente, y lo congela en las líneas. El cliente nunca envía precios. El `publicId` (UUIDv7 del cliente) es la clave de idempotencia: repetirlo con las mismas líneas devuelve el mismo pedido; con otras líneas responde `CONFLICT`.
- **Desde una cotización vigente (`quotePublicId`):** la cotización pasa a pedido conservando `publicId`, número, precios y tasa. Repetir la llamada devuelve el pedido. Vencida: `CONFLICT` en `validUntil` con `requote: true`. `convertQuoteToOrder(publicId)` es lo mismo con retiro en tienda.

Despacho: `deliveryType` es `PICKUP` (por defecto) o `DELIVERY`. Con `DELIVERY` son obligatorios `deliveryAddress` y `authorizedReceiver` (`VAL-001`).

## Reserva de existencias

- Se reserva en la misma transacción que crea el pedido, por `RESERVATION_TTL_MINUTES` (parámetro PL-17, hoy 60).
- Solo cuentan los quants `AVAILABLE` en ubicaciones vendibles y activas: custodia y dañados quedan fuera.
- Las líneas se procesan por `productId` y los quants se bloquean `FOR UPDATE` en orden de id, así dos pedidos con los mismos productos no se bloquean entre sí. Cada actualización vuelve a exigir `qty_on_hand - qty_reserved >= n`; el CHECK `quant_cantidades` es la última defensa.
- Si una línea no alcanza, responde `CONFLICT` en `lines.<i>.qty` (con `productId` en `details`) y no queda nada: ni pedido ni reserva parcial.
- Una línea puede reservar en varias ubicaciones: hay una fila `StockReservation` por línea y ubicación.
- `Product.qtyReserved` se recalcula en la misma transacción.

## Pago reportado

`reportPayment(input)` registra un `Payment` `REPORTED` con su `PaymentPartial` sobre el pedido. El pedido **no** queda cobrado: finanzas lo verifica o rechaza (AF-03).

- La tasa (`rate_id`, `exchange_rate_ves`) y `amount_usd_equivalent` los calcula el servidor: el monto si el medio es en USD, si no monto / tasa, 2 decimales ROUND_HALF_UP.
- `receiptImageUrl` es obligatorio (URL http/https). Los medios electrónicos exigen `referenceNumber` (RN-06).
- Idempotente por el `publicId` del pago.
- Solo el dueño del pedido reporta. No se acepta si el pedido no está abierto o si su reserva ya se liberó.
- `orderPayments(publicId)` lista los pagos del pedido.

Los medios de pago (`CASH_USD`, `CASH_VES`, `ZELLE`, `PAGO_MOVIL`, `TRANSFER_VES`, `POS_CARD`) se crean en el seed.

## Liberación y consumo

`ReservationsService` (en `src/orders/`) es el único que cambia reservas, siempre a través de `InventoryService`:

- `release(tx, saleId, reason, actor)`: devuelve las unidades. Motivos `PAYMENT_REJECTED` (lo llamará AF-03), `ORDER_CANCELLED` (GC-09) y `EXPIRED`. Es idempotente.
- **Vencimiento automático:** una tarea cada minuto (`ReservationsScheduler`, `@nestjs/schedule`) libera reservas `ACTIVE` vencidas cuyo pedido no tiene pago `VERIFIED`. Se audita con usuario nulo. Con varias instancias es seguro: la liberación exige la reserva `ACTIVE` y bloquea el pedido.
- `consume(tx, saleId, actor)`: al despachar el pedido (GC-07, ver abajo) convierte las reservas en la salida `OUTGOING_SALE` del pedido (una sola, índice `picking_salida_unica`), con un movimiento por reserva hacia la ubicación virtual de clientes del almacén. Las reservas quedan `CONSUMED` con `consumed_move_id`. Una segunda llamada responde `CONFLICT` sin tocar existencias.

## Armado del pedido (GC-06)

Soporte para la web y la app móvil. Nada de esto reserva: `placeOrder` vuelve a validar existencias y precios, y su `publicId` evita que un reintento (por ejemplo, la cola sin conexión del móvil) cree un segundo pedido o descuente dos veces.

- `orderDraft(input: { lines })`: por línea, `availableQty` (unidades libres en ubicaciones vendibles: `Product.qty_available - qty_reserved`, sin custodia ni dañados, nunca negativo), `inStock`, precios USD y VES, y el impuesto (`taxPct`, `taxAmountUsd`, `taxAmountVes`); el subtotal, `taxTotalUsd`/`taxTotalVes` y el total en ambas monedas y `rate { value, effectiveDate, registeredAt }`. Una sola consulta de productos y una sola tasa para todo el resumen. Los productos inactivos, inexistentes o sin precio se omiten y se listan en `omittedProductIds`. Sin ficha de partner responde `CONFLICT`.
- `myPurchaseHistory(skip, take)`: productos activos que el cliente compró en pedidos confirmados, agrupados (veces, cantidad total, última cantidad y fecha), los más recientes primero. Para repetir una compra se pasa por `orderDraft`/`placeOrder`: los precios y la tasa son los de hoy.
- `myVehicleParts(clientCarPublicId, categoryId, determinantValue, skip, take)`: piezas compatibles con un vehículo guardado (`ClientCar`), con la búsqueda por vehículo de `src/stock`. Un vehículo ajeno, inactivo o inexistente responde `NOT_FOUND`. Puede responder `VariantRequired` cuando la categoría pide una variable técnica.
- `cost_usd` nunca se expone.

## Despacho y entrega (GC-07)

Sin rutas ni flotas. Transiciones de `fulfillment_status`:

| Desde | Hacia | Cuándo |
|---|---|---|
| `RECEIVED` | `SENT` | `markOrderSent`: guarda `sent_at` y `sent_by` |
| `SENT` | `DELIVERED` | `markOrderDelivered`: guarda `delivered_at` (fecha de recepción del cliente) y `delivered_by` |
| `RECEIVED` | `DELIVERED` | Solo `PICKUP`: retiro en tienda sin envío |

- Cualquier otra transición responde `CONFLICT` con `details { from, to }` (`errors.orders.invalidTransition`).
- **Pago:** no se despacha un pedido cuyos pagos `VERIFIED` no cubren el total (`errors.orders.paymentNotVerified`), salvo venta a crédito (`is_credit_sale`).
- **Existencias:** el pedido sale del inventario al despacharse (`SENT`, o `DELIVERED` en retiro en tienda): sus reservas activas se consumen en la salida única. Si la reserva ya se liberó (venció o se rechazó el pago) responde `CONFLICT` (`reservationReleased`).
- **Vencimiento del crédito:** el plazo corre desde la confirmación de la venta, no desde la entrega. `due_date` = día de confirmación en Caracas + `days_due` de la última cuota del término de pago (la misma regla que aplica `CreditService` al confirmar). Al entregar, un vencimiento fijado en la confirmación se mantiene; si un pedido a crédito llega sin él, se calcula desde su `confirmed_at` con el término del pedido o, si no tiene, del cliente. Se guarda como fecha sin hora. Sin término de pago queda nulo.
- `receivedAt` es opcional (por defecto ahora); no puede ser futura ni anterior al envío (`VAL-001`).
- **Concurrencia e idempotencia:** el pedido se bloquea y la actualización exige el estado anterior. Repetir una transición ya hecha devuelve el pedido sin error ni segunda salida; si otro cambio ganó, `CONFLICT` sin pisar.
- Cada cambio se audita (`UPDATE` sobre `Sale` con el estado anterior y el nuevo).
- `ordersToDispatch(status, skip, take)`: pedidos confirmados en un estado (por defecto `RECEIVED`), los más antiguos primero.

## Permisos

| Operación | Quién |
|---|---|
| `placeOrder`, `convertQuoteToOrder`, `reportPayment`, `myOrders`, `order`, `orderPayments` | Cualquier usuario autenticado, sobre sus propios pedidos (los ajenos responden `NOT_FOUND`) |
| `orders`, `ordersCount`; ver cualquier `order` | `orders.order.read` (VENDEDOR, CAJERO, ALMACENISTA, GERENTE) |
| `orderDraft`, `myPurchaseHistory`, `myVehicleParts` | Cualquier usuario autenticado, sobre su propio historial y vehículos |
| `ordersToDispatch` | `orders.dispatch.read` (ALMACENISTA; GERENTE por `*.*.read`) |
| `markOrderSent`, `markOrderDelivered` | `orders.dispatch.update` (ALMACENISTA, GERENTE; ADMIN por `*`) |

`StockReservation` ya no tiene CRUD genérico. Desde GC-03 tampoco `Sale`, `SaleLine`, `Payment`, `PaymentPartial`, `Invoice` ni `InvoiceLine`: `fulfillment_status` solo cambia por estas reglas.

## Pendiente con negocio

- Valor final de `RESERVATION_TTL_MINUTES` (hoy 60).
- Qué pasa con un pedido cuya reserva venció: hoy queda `CONFIRMED` sin reserva y no acepta pagos; la cancelación formal es de GC-09.
- El comprobante se guarda como URL. Para subir el archivo se puede reutilizar el almacenamiento de SE-04 (`@nestjs/storage` con URL firmada); falta decidir si va aquí o en AF-04.
- El costo de la salida usa `Product.cost_usd`; no consume capas FIFO.
- Verificación y rechazo del pago son de AF-03.
- Retiro en tienda de `RECEIVED` a `DELIVERED` sin pasar por `SENT` (RF-05 de GC-07): implementado así, confirmar.
- No se despacha sin pago verificado salvo crédito (RF-06 de GC-07): confirmar.
- Con varias cuotas, el vencimiento usa la última (RT-03 de GC-07): confirmar.
- Tope de tiempo sin conexión del móvil (`OFFLINE_MAX_TTL_HOURS`, GC-06): el backend solo garantiza la idempotencia.
