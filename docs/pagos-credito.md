# Cuenta de crédito y pagos reportados (AF-02)

Módulo `src/payments/`. Permite al cliente autenticado consultar sus órdenes a crédito con saldo pendiente y vencimiento, y reportar pagos en estado `REPORTED` (sin reducir saldos hasta que cobranza los verifique en AF-03).

## Operaciones GraphQL

- `Query.myCreditAccount(skip, take): [CreditOrder!]!` (cliente autenticado; filtrado por su `partnerId`)
  - Devuelve `publicId`, `orderNumber`, `totalUsd`, `verifiedPaidUsd`, `balanceDueUsd`, `dueDate`, `isOverdue` y `confirmedAt`.
- `Mutation.reportCreditPayment(input: ReportCreditPaymentInput!): Payment` (cliente autenticado)
  - Idempotente por `publicId` (UUIDv7 generado en el cliente; reenviar con datos distintos responde `CONFLICT` `idempotencyMismatch`).
  - Solo acepta órdenes propias (`FORBIDDEN` en orden ajena) que sean a crédito, `CONFIRMED` y con `balanceDueUsd > 0` (`CONFLICT` `errors.payments.saleNotPayable`).
  - Valida `referenceNumber` obligatorio cuando `PaymentMethod.requiresReference = true` (RN-06) y `description` obligatoria (RF-07.3).
  - Calcula `amountUsdEquivalent` con `RateService.at(paymentDate)` usando `Prisma.Decimal` (`ROUND_HALF_UP` a 2 decimales) y rechaza montos superiores al saldo pendiente (`errors.payments.amountExceedsBalance`).
  - Crea el `Payment` en estado `REPORTED` **sin** crear `PaymentPartial` ni modificar `Sale.balanceDueUsd` o `Partner.currentBalanceUsd`.
  - Si la referencia ya existe para el mismo medio de pago, registra `duplicateReferenceWarning: true` en `AuditLog` y en el aviso a cobranza sin rechazar automáticamente (RF-05).
- `Query.myPayments(skip, take): [Payment!]!` (cliente autenticado; solo pagos propios).
- `Query.payments(filter, skip, take): [Payment!]!` (`payments.payment.read`: `CAJERO`, `GERENTE`, `ADMIN`).
- `Query.pendingPayments(skip, take): [Payment!]!` (`payments.payment.verify` o `payments.payment.read`): cola de pagos `REPORTED`.
- `Mutation.verifyPayment(input: VerifyPaymentInput!): Payment` (`payments.payment.verify`):
  - Exige separación de funciones (`reportedBy !== verifier`).
  - Bloquea `Sale` y `Partner` (`FOR UPDATE`), realiza `UPDATE ... WHERE status = 'REPORTED'` condicional, recalcula el equivalente USD con `RateService.at(paymentDate)` para pagos en VES (o tasa `1` para USD sin consultar tasa), crea/actualiza `PaymentPartial`, reduce `Sale.balanceDueUsd` y `Partner.currentBalanceUsd` y registra `APPROVE` en `AuditLog`.
- `Mutation.rejectPayment(input: RejectPaymentInput!): Payment` (`payments.payment.reject`):
  - Exige `reason` obligatorio (RN-18), marca el pago `REJECTED` de forma condicional sin alterar saldos, y registra `REJECT` en `AuditLog`.
- `Mutation.extractReceipt(input: ExtractReceiptInput!): ReceiptSuggestion` (AF-04; cliente autenticado sobre su propio pago o personal con `payments.receipt.extract` / `payments.payment.read`):
  - Orquesta el puerto `RECEIPT_EXTRACTION_GATEWAY` con timeout configurable (`RECEIPT_EXTRACTION_TIMEOUT_MS`, 10 s por defecto) y validación estricta de respuesta.
  - Guarda el resultado en `Payment.aiExtraction` sin modificar `status`, `PaymentPartial` ni saldos (RN-03 / RN-07). Ante error, timeout o respuesta ilegible/malformada devuelve `readable: false` para que continúe la carga manual.
  - Al verificar el pago en AF-03, si los datos finales difieren de `aiExtraction`, se registran las diferencias (`aiDiscrepancies`) en la auditoría.

> Nota: la mutation `reportPayment` de `src/orders/` (GC-05) se mantiene separada para pedidos online con reserva; los abonos a cuenta de crédito usan `reportCreditPayment`.
