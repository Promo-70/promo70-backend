# Partners y cotizaciones (GC-04)

## Partners: cliente, proveedor o ambos

`Partner` es la ficha comercial de un tercero. `partner_type` dice qué es:

| Tipo | Qué puede hacer | Campos propios |
|---|---|---|
| `CUSTOMER` | Comprar: cotizaciones, pedidos, ventas, facturas, pagos, vehículos del cliente, garantías | `customer_category` (elige la lista de precios por defecto), `price_list_id`, `credit_limit_usd`, `current_balance_usd` (saldo, solo lectura) |
| `SUPPLIER` | Vender a la empresa: órdenes de compra, reglas de reposición | `supplier_lead_time_days`, `supplier_conditions` |
| `BOTH` | Las dos cosas | Todos |

Campos comunes: RIF o cédula (`tax_id`), nombre, correo, teléfono, dirección, condición de pago, consentimiento de marketing y `is_active`.

- Enviar un campo del lado que el partner no tiene responde `VAL-001`.
- Al cambiar el tipo se limpian los campos del lado que se quita.
- No se puede quitar el lado cliente si el partner tiene ventas o saldo, ni el lado proveedor si tiene compras o reglas de reposición (`CONFLICT` en `partnerType`).
- Compras (SE-05) ya solo acepta proveedores `SUPPLIER` o `BOTH`. Las cotizaciones solo aceptan clientes `CUSTOMER` o `BOTH`.

### Una ficha por usuario

Todo usuario tiene su ficha de partner. Un trigger de base de datos (`User_ensure_partner`) la crea al insertar el usuario por cualquier vía (registro, alta administrativa, seeds): tipo `CUSTOMER`, con el nombre y el correo del usuario y sin RIF. El mismo trigger impide dejar un usuario sin ficha. La migración creó la ficha de los usuarios existentes.

- `me { partnerId }` apunta a la ficha.
- `myPartner` la muestra y `updateMyPartner` deja completar RIF, nombre, correo, teléfono, dirección y consentimiento de marketing. El usuario no toca crédito, lista de precios ni tipo.
- `tax_id` pasó a ser opcional por esto; sigue siendo único entre los valores presentes. Se guarda sin separadores y en mayúsculas (`J123456789`).

### CRUD del personal

`partners`, `partnersCount`, `partner`, `createPartner`, `updatePartner` y `deletePartner` reemplazan el CRUD genérico con los mismos nombres. Ahora validan, auditan cada cambio y exigen permisos:

- `partners.partner.read|create|update|delete` (VENDEDOR lee, crea y edita; GERENTE y ADMIN todo).
- `partners.credit.update` para límite de crédito, condición de pago y lista de precios (GERENTE, ADMIN).
- En un cliente (`CUSTOMER` o `BOTH`), `updatePartner` no cambia `creditLimitUsd` ni `paymentTermId`: eso se hace solo con `setCustomerCredit` (`credit.limit.update`, motivo obligatorio y auditoría, AF-01). Enviar otro valor responde `VAL-001` en ese campo; enviar el valor actual se acepta. `createPartner` sí los fija al crear.
- `deletePartner` solo borra un partner al que nada se refiere; si no, responde `CONFLICT` y hay que desactivarlo.

## Cotizaciones

| Operación | Quién |
|---|---|
| `requestQuote(input)` | El cliente para sí mismo; el personal con `sales.quote.create` para cualquier cliente (`customerId`) |
| `myQuotes`, `quote(publicId)` | El cliente ve las suyas; con `sales.quote.read` se ven todas. Una ajena responde `NOT_FOUND` |
| `convertQuoteToOrder(publicId)`, `requote(publicId, newPublicId)` | El dueño o el personal con `sales.quote.create` |
| `quotes`, `quotesCount` | `sales.quote.read` |

- **Precios del servidor:** cada línea toma el precio con la lista por defecto del cliente (GC-02), u otra lista compatible elegida con `priceListId` y el permiso `sales.priceList.override` (ver `docs/listas-precios.md`), y la tasa oficial vigente. Se congelan en la línea `unit_price_usd`, `unit_price_ves`, los subtotales y `price_list_rule_id`; la venta guarda `rate_id` y `exchange_rate_ves`. VES = USD × tasa, 2 decimales, ROUND_HALF_UP.
- **Vigencia:** `valid_until` = ahora + `QUOTE_VALIDITY_DAYS`. Es convertible estrictamente antes de esa hora; `quoteExpired` lo indica.
- **Idempotencia:** el `publicId` (UUIDv7 del cliente) es obligatorio; repetirlo devuelve la misma cotización y repetirlo con otras líneas responde `CONFLICT`.
- **Conversión:** una cotización vigente pasa a `CONFIRMED` con `confirmed_at`, mismos precios y misma tasa, auditada. La actualización exige `status = QUOTATION AND valid_until > now()`, así que dos conversiones no coinciden. Vencida: `CONFLICT` en `validUntil` con `requote: true`, y `requote` crea una nueva a precios de hoy.
- **Reserva:** cotizar no mueve existencias. Desde GC-05, convertir reserva las unidades del pedido (ver [pedidos.md](pedidos.md)).
- **Número:** `V-000001`, de la secuencia `sale_order_number_seq`; el pedido conserva el número de su cotización.

## Pendiente con negocio

- Impuestos (v2.8): el precio es sin impuesto. Si el producto tiene un `Tax` activo, la línea suma `subtotal_usd × porcentaje / 100` (2 decimales, ROUND_HALF_UP) y congela `tax_id`, `tax_pct`, `tax_amount_usd` y `tax_amount_ves` (= impuesto USD × tasa). La venta guarda `tax_total_usd`, `tax_total_ves` y `total = subtotal + impuestos`. Sin impuesto o con el impuesto inactivo, la línea es exenta. Ver `docs/impuestos.md`.
- Descuentos: todavía no se aplican.
- Valor final de `QUOTE_VALIDITY_DAYS`.
- El CRUD genérico de `Sale` y `SaleLine` sigue existiendo hasta GC-03/GC-05; permite crear ventas sin estas reglas a quien tenga `sales.sale.create`.
