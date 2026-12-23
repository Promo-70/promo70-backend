# Reportes administrativos por período y comprobante del cliente (AF-06)

Módulo `src/reports/`. Provee los cuatro reportes administrativos con agregaciones en PostgreSQL (sin sumar jamás USD y VES en una sola cifra) y la consulta del comprobante (`Invoice` tipo `FC`) para el cliente.

## Operaciones GraphQL

- `Query.purchasesReport(period: PeriodInput!, skip, take): PurchasesReport` (`reports.purchases.read`; montos de costo requieren `pricing.cost.read`)
  - Compras en estado `RECEIVED` o `PARTIALLY_RECEIVED` dentro del período, totales por moneda y detalle paginado.
- `Query.stockReport(asOf: DateTime!, skip, take): StockReport` (`reports.stock.read`; `unitCostUsd` y `valuationUsd` requieren `pricing.cost.read`, RN-19)
  - Cantidades disponibles, reservadas, en custodia y dañadas por producto.
- `Query.salesReport(period: PeriodInput!, skip, take): SalesReport` (`reports.sales.read`)
  - Ventas `CONFIRMED` en el período usando las tasas congeladas de cada operación (RF-04), con totales separados en USD y VES; las ventas `CANCELLED` se reportan aparte en `cancelledTotals` junto al conteo de notas de crédito (`NC`).
- `Query.cashReport(period: PeriodInput!, skip, take): CashReport` (`reports.cash.read`)
  - Cierres de caja (`CLOSED_MATCHED` y `CLOSED_WITH_DIFFERENCE`) del período con totales `expected`, `counted` y `difference` separados por moneda.
- `Query.myReceipt(salePublicId: String!): Invoice` (cliente autenticado)
  - Devuelve el comprobante `FC` (con `invoiceLines`) de una operación propia; una operación ajena responde `FORBIDDEN`.
