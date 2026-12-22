# Pedidos en línea (GC-05)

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
- `consume(tx, saleId, actor)`: cuando el pago se verifica y se confirma la orden, convierte las reservas en la salida `OUTGOING_SALE` del pedido (una sola, índice `picking_salida_unica`), con un movimiento por reserva hacia la ubicación virtual de clientes del almacén. Las reservas quedan `CONSUMED` con `consumed_move_id`. Una segunda llamada responde `CONFLICT` sin tocar existencias.

## Permisos

| Operación | Quién |
|---|---|
| `placeOrder`, `convertQuoteToOrder`, `reportPayment`, `myOrders`, `order`, `orderPayments` | Cualquier usuario autenticado, sobre sus propios pedidos (los ajenos responden `NOT_FOUND`) |
| `orders`, `ordersCount`; ver cualquier `order` | `orders.order.read` (VENDEDOR, CAJERO, ALMACENISTA, GERENTE) |

`StockReservation` ya no tiene CRUD genérico.

## Pendiente con negocio

- Valor final de `RESERVATION_TTL_MINUTES` (hoy 60).
- Qué pasa con un pedido cuya reserva venció: hoy queda `CONFIRMED` sin reserva y no acepta pagos; la cancelación formal es de GC-09.
- El comprobante se guarda como URL. Para subir el archivo se puede reutilizar el almacenamiento de SE-04 (`@nestjs/storage` con URL firmada); falta decidir si va aquí o en AF-04.
- El costo de la salida usa `Product.cost_usd`; no consume capas FIFO.
- Verificación y rechazo del pago y la llamada a `consume` son de AF-03.
