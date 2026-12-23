# Promociones, contacto y consentimiento (SC-03)

## Consulta pública

`activePromotions(skip, take)` es pública: promociones con `isActive` y `startDate <= ahora <= endDate`. Solo muestra repuestos activos con precio publicado (`priceUsd > 0`). El descuento se calcula contra el precio actual del repuesto; una línea cuyo precio promocional ya no es menor (porque el precio bajó) se omite, sin fallar la consulta. El precio en VES usa la tasa oficial vigente (null si no hay tasa).

`businessContact` devuelve el parámetro `BUSINESS_CONTACT_INFO`, o null si el parámetro no existe; cualquier otro error se propaga.

## Administración

| Operación | Permiso |
| --- | --- |
| `promotions`, `promotion` | `promotions.promotion.read` |
| `createPromotion` | `promotions.promotion.create` |
| `updatePromotion`, `withdrawPromotion`, `addPromotionLine`, `updatePromotionLine` | `promotions.promotion.update` |
| `removePromotionLine` | `promotions.promotion.delete` |

Roles (RT-05): VENDEDOR lee, CATALOGO lee, crea y edita, GERENTE tiene `promotions.*` y ADMIN `*`.

- **Fechas:** ISO con zona (`2026-12-01T08:00:00-04:00`) o un día sin hora (`YYYY-MM-DD`), leído en Caracas (UTC-4): el inicio es 00:00 y el fin 23:59:59.999 de ese día. El fin debe ser posterior al inicio.
- **Líneas:** un repuesto una sola vez por promoción (índice único `promocion_producto_unico`). El precio promocional, con 2 decimales, debe ser menor al precio USD actual del repuesto; el descuento lo calcula el servidor.
- **Retirar:** `withdrawPromotion` solo pone `isActive = false`, sin revalidar fechas.
- **Eliminar una línea:** si alguna línea de venta la referencia (`SaleLine.promotion_line_id`), responde `CONFLICT` en `lineId`; se retira la promoción en su lugar.

## Precio de venta

Las promociones son solo informativas: el precio de cotizaciones, pedidos y ventas de mostrador todavía no las aplica (pendiente de la tarea de ventas y listas de precios).

## Consentimiento de contacto

`myMarketingConsent` y `setMarketingConsent(accepts)` (usuario autenticado) leen y cambian `Partner.acceptsMarketingContact` con `marketingConsentUpdatedAt`. El cambio bloquea la fila del partner antes de leer el valor anterior y se audita en la misma transacción; repetir el mismo valor no escribe ni audita.
