# Reportes administrativos por período y comprobante del cliente (AF-06)

Módulo `src/reports/`. Provee los cuatro reportes administrativos con agregaciones en PostgreSQL (sin sumar jamás USD y VES en una sola cifra) y la consulta del comprobante (`Invoice` tipo `FC`) para el cliente.

## Operaciones GraphQL

- `Query.purchasesReport(period: PeriodInput!, skip, take): PurchasesReport` (`reports.purchases.read`; montos de costo requieren `pricing.cost.read`)
  - Compras recibidas en el período: `RECEIVED` o `PARTIALLY_RECEIVED` con una recepción `INCOMING_PURCHASE` completada (`StockPicking.completed_at`) dentro del período; `receivedAt` es la última.
  - Los montos son el valor de lo recibido en el período, no el total de la orden: por cada `StockMove` hecho de esas recepciones, `done_qty × (subtotal_with_tax_usd / ordered_qty)` de su línea de compra, sumado por compra y redondeado a céntimos. Una compra recibida en varias recepciones o períodos cuenta cada recepción una sola vez, en el período en que se completó, y lo pendiente por recibir no cuenta. `orderTotalUsd` muestra el total de la orden como referencia (no se suma).
  - `totals` en la moneda en que se pactó cada compra: las compras en USD suman el valor recibido como USD y las compras en VES suman `valor recibido USD × exchange_rate_value` (tasa congelada de la compra) como VES; nunca se mezclan. `usdEquivalentTotals` da el equivalente USD de todas, y `bySupplier` los totales por proveedor y moneda. Sin `pricing.cost.read` los montos vienen vacíos o `null`.
- `Query.stockReport(asOf: DateTime!, skip, take): StockReport` (`reports.stock.read`; `unitCostUsd` y `valuationUsd` requieren `pricing.cost.read`, RN-19)
  - Cantidades a la fecha `asOf` por producto: las actuales menos el efecto neto de los movimientos (`StockMoveLine`) de recepciones/salidas `COMPLETED` después de `asOf`, contando solo ubicaciones con existencia (`INTERNAL`, `CUSTODY`, `DAMAGED`): disponible = condición `AVAILABLE` en ubicaciones vendibles, custodia = `IN_CUSTODY`, dañado = `DAMAGED`.
  - Reservado a una fecha pasada = reservas (`StockReservation`) creadas antes y aún activas en ese momento; para una fecha no pasada, el reservado actual.
  - Valoración = disponible a la fecha × costo promedio actual (`Product.costUsd`): el modelo no guarda historial de costos, así que una fecha pasada usa el costo de hoy.
- `Query.salesReport(period: PeriodInput!, skip, take): SalesReport` (`reports.sales.read`)
  - Ventas `CONFIRMED` en el período usando las tasas congeladas de cada operación (RF-04), con totales separados en USD y VES; las ventas `CANCELLED` (por fecha de anulación) se reportan aparte en `cancelledTotals` junto al conteo de notas de crédito (`NC`).
  - `breakdown`: montos y cantidad de operaciones por canal (`COUNTER`, `WEB`, `MOBILE`), estado y moneda (RF-03).
- `Query.cashReport(period: PeriodInput!, skip, take): CashReport` (`reports.cash.read`)
  - Cierres de caja (`CLOSED_MATCHED` y `CLOSED_WITH_DIFFERENCE`) del período con totales `expected`, `counted` y `difference` separados por moneda.
- `Query.myReceipt(salePublicId: String!): Invoice` (cliente autenticado)
  - Devuelve el comprobante `FC` (con `invoiceLines`) de una operación propia; una operación ajena, inexistente o sin comprobante responde `NOT_FOUND` (no revela que exista).
