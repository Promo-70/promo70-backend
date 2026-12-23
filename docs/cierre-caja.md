# Cierre de caja por moneda y medio de pago (AF-05)

Módulo `src/cash-closing/`. Gestiona el arqueo y cierre de sesiones de caja (`POSSession` / `POSSessionLine`) manteniendo **USD y VES estrictamente separados** (RN-20).

## Operaciones GraphQL

- `Mutation.startCashClosing(posSessionPublicId: String!): CashClosingPreview` (`cashclosing.session.close`)
  - Transiciona condicionalmente `OPEN -> CLOSING_CONTROL` (con `SELECT ... FOR UPDATE`).
  - Agrupa los pagos `VERIFIED` de la sesión por `(paymentMethod, currency)` sumando `amountOriginal` en `Prisma.Decimal`.
  - Informa `pendingPaymentsCount` si existen pagos `REPORTED` sin verificar en la sesión (excluidos de lo esperado, RF-08).
- `Mutation.confirmCashClosing(input: ConfirmCashClosingInput!): CashClosingReport` (`cashclosing.session.close` / `cashclosing.difference.authorize`)
  - Lee las tolerancias exclusivamente desde `SystemParameterService` (`CASH_DIFF_TOLERANCE_USD` y `CASH_DIFF_TOLERANCE_VES`; si faltan, falla con `errors.cashClosing.toleranceMissing`).
  - Calcula `differenceAmount = countedAmount - expectedAmount` (respetando el CHECK `arqueo_diferencia`).
  - Si alguna línea supera la tolerancia de su moneda sin `authorization`, notifica a gerencia (`APPROVAL_PENDING`) y responde `DIFFERENCE_AUTHORIZATION_REQUIRED` con el detalle por línea.
  - Con `authorization { reason }`: requiere `cashclosing.difference.authorize`, `reason` obligatorio (RN-18) y separación de funciones (`authorizer !== cashier`, RF-07). Cierra como `CLOSED_WITH_DIFFERENCE` con auditoría `APPROVE`; si cuadra dentro de tolerancia, cierra como `CLOSED_MATCHED` con auditoría `UPDATE`.
- `Query.cashClosingReport(posSessionPublicId: String!): CashClosingReport` (`cashclosing.report.read` o `cashclosing.session.close`).
