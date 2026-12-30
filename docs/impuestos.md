# Impuestos en la venta (v2.8)

El precio de venta (`Product.price_usd` y el que sale de las listas de precios) es **sin impuesto**. El impuesto del producto se suma encima y lo paga el cliente.

## Configuración

- Los impuestos se cargan en `Tax` (`code`, `name`, `percentage`, `is_active`), con el CRUD genérico (permisos `finance.tax.*`). Ejemplo: `IVA`, 16.00.
- Cada producto apunta a su impuesto con `Product.tax_id`, en el catálogo o en la importación (columna `tax_code`).
- Producto sin `tax_id`, o con un impuesto inactivo: exento.

## Cálculo por línea

Lo hace el servidor al cotizar (cotización web, venta de mostrador y resumen del pedido):

| Campo de `SaleLine` | Valor |
|---|---|
| `tax_id` | Impuesto del producto al cotizar; nulo = exento |
| `tax_pct` | Porcentaje congelado (0 = exento) |
| `tax_amount_usd` | `subtotal_usd × tax_pct / 100`, 2 decimales, ROUND_HALF_UP |
| `tax_amount_ves` | `tax_amount_usd × tasa`, 2 decimales, ROUND_HALF_UP |

Los totales de la venta:

- `tax_total_usd` y `tax_total_ves`: suma de las líneas.
- `total_usd = subtotal_usd + tax_total_usd`.
- `total_ves`: suma de `subtotal_ves + tax_amount_ves` de las líneas.

Ejemplo: 3 × 10.80 = 32.40 USD con IVA 16 % → impuesto 5.18 USD (5.184 redondeado), total 37.58 USD.

El impuesto queda congelado como el precio: si luego cambia el porcentaje o el impuesto del producto, las cotizaciones y ventas ya hechas no cambian. Una cotización que se recotiza toma el impuesto vigente.

## Comprobante, crédito y notas de crédito

- El comprobante FC copia por línea `tax_id` y `tax_amount_usd`, con `total_usd = subtotal_usd + tax_amount_usd`. El total del comprobante es el de la venta.
- Los pagos, el saldo a crédito (`balance_due_usd`) y el límite de crédito trabajan sobre el total con impuesto.
- Las notas de crédito (anulación y garantía) ya reparten el impuesto de las líneas del FC en proporción.

## Alcance

El comprobante interno es informativo: el negocio emite su factura fiscal aparte (RF-05.5). Las ventas anteriores a v2.8 quedan con impuesto 0 (total = subtotal), como se calcularon.

## API

- Cotización y venta: `Sale.taxTotalUsd`, `Sale.taxTotalVes` y, por línea, `SaleLine.taxPct`, `taxAmountUsd`, `taxAmountVes` y la relación `tax`.
- `orderDraft`: `taxPct`, `taxAmountUsd` y `taxAmountVes` por línea; `taxTotalUsd` y `taxTotalVes` en el resumen.
- `myOrder`: `taxTotalUsd`, `taxTotalVes` y el impuesto de cada línea.
