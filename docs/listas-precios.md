# Listas de precios

Precios en USD por cliente (GC-02, v2.4 y v2.7 del modelo). Módulos `src/price-lists` (administración) y
`src/pricing` (cálculo).

## Qué tiene una lista

- **`PriceList`**: código (`PUBLICO`, `TALLER`…), ajuste general sobre `Product.priceUsd`
  (`defaultAdjustmentPct`: `-10` = 10 % de descuento), vigencia (`validFrom`, `validTo`) e `isActive`.
- **`customerCategory`**: la vuelve la lista por defecto de esa categoría de cliente (una por categoría).
- **`allowedCustomerCategories`** (tabla `PriceListCustomerCategory`): categorías de cliente para las que
  la lista está permitida. Se envía en `createPriceList` / `updatePriceList`; al actualizar, la lista enviada
  reemplaza la anterior y `null` o `[]` la vacía.
- **Reglas** (`PriceListRule`): excepciones por producto o por categoría de producto (y sus subcategorías),
  con precio fijo o porcentaje propio, y cantidad mínima para precios por volumen.

## Listas compatibles con un cliente

Son las activas y vigentes, sin repetir, en este orden:

1. La asignada al cliente (`Partner.priceListId`, la fija gerencia con `partners.credit.update`).
2. La lista por defecto de su categoría (`PriceList.customerCategory`).
3. Las permitidas para su categoría (`allowedCustomerCategories`), por código.

La **primera es la lista por defecto** de sus ventas. Si no hay ninguna, la venta queda con
`priceListId = null` y se cobra el `priceUsd` del producto.

`customerPriceLists(customerId)` devuelve esas listas con `isDefault` en la primera
(permiso `sales.priceList.override`).

## Precio de una línea

Con la lista elegida: regla del producto con la mayor cantidad mínima que no pase la cantidad; si no, la de
la categoría más cercana del producto; si no, `priceUsd` con el ajuste general. Sin lista, `priceUsd`. El
precio se congela en la línea (`unitPriceUsd`, `unitPriceVes`, `priceListRuleId`) y la lista en
`Sale.priceListId`.

## Cambiar la lista en una venta

- `requestQuote` y `createCounterOrder` aceptan `priceListId`. Vacío = la lista por defecto.
- Elegir una exige **`sales.priceList.override`** (GERENTE y ADMIN por `sales.*`; se puede dar a otro rol).
  Sin él: `FORBIDDEN` con `required: ["sales.priceList.override"]`, antes de calcular nada.
- Solo se aceptan listas compatibles con el cliente; cualquier otra responde `VAL-001` en `priceListId`.
- La auditoría de la venta guarda `priceListId` y, si no es la de por defecto,
  `priceListOverride: { defaultPriceListId }`.
- Repetir la petición con el mismo `publicId` y otra lista responde `CONFLICT` (idempotencia).
- `requote` conserva la lista elegida si quien recotiza tiene el permiso y la lista sigue compatible; si no,
  usa la lista por defecto de hoy.
- Convertir la cotización en pedido y confirmar la venta de mostrador no recalculan: quedan los precios
  cotizados.
- Los pedidos en línea del cliente (GC-05) y `productPrice` usan siempre la lista por defecto.
