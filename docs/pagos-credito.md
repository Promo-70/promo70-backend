# Cuenta de crédito y pagos reportados (AF-02)

Módulo `src/payments/`. Permite al cliente autenticado consultar sus órdenes a crédito con saldo pendiente y vencimiento, y reportar pagos en estado `REPORTED` (sin reducir saldos hasta que cobranza los verifique en AF-03).

## Operaciones GraphQL

- `Query.myCreditAccount(skip, take): [CreditOrder!]!` (cliente autenticado; filtrado por su `partnerId`)
  - Devuelve `publicId`, `orderNumber`, `totalUsd`, `verifiedPaidUsd`, `balanceDueUsd`, `dueDate`, `isOverdue` y `confirmedAt`.
- `Mutation.reportCreditPayment(input: ReportCreditPaymentInput!): Payment` (cliente autenticado)
  - Idempotente por `publicId` (UUIDv7 generado en el cliente; reenviar con otra orden, monto, medio, fecha, referencia o descripción responde `CONFLICT` `idempotencyMismatch`).
  - Solo acepta órdenes propias (una orden ajena o inexistente responde `NOT_FOUND`, sin revelar que existe) que sean a crédito, `CONFIRMED` y con `balanceDueUsd > 0` (`CONFLICT` `errors.payments.saleNotPayable`).
  - Valida `referenceNumber` obligatorio cuando `PaymentMethod.requiresReference = true` (RN-06) y `description` obligatoria (RF-07.3).
  - `receiptImageUrl` (opcional) debe estar en un host de almacenamiento de comprobantes, los mismos que lee `extractReceipt` (ver abajo); otro host responde `VAL-001` en `receiptImageUrl`, así todo comprobante guardado se puede extraer después.
  - Calcula `amountUsdEquivalent` con `Prisma.Decimal` (`ROUND_HALF_UP` a 2 decimales). Un medio en VES exige la tasa oficial de `paymentDate` (`RateService.at`; sin ella `SERVICE_UNAVAILABLE`); un medio en USD no la necesita (equivalente = monto) y solo guarda como referencia la tasa vigente en esa fecha o, si no hay, la última registrada (`Payment.rate_id` es obligatorio).
  - Con la orden bloqueada (`FOR UPDATE`), rechaza montos superiores al saldo pendiente menos los pagos aún `REPORTED` sobre la orden (`CONFLICT` en `amountOriginal`, `errors.payments.amountExceedsBalance`).
  - Crea el `Payment` en estado `REPORTED` con un `PaymentPartial` provisional hacia la orden indicada (guarda el vínculo pago → orden desde el reporte), **sin** modificar `Sale.balanceDueUsd` ni `Partner.currentBalanceUsd`: los montos aplicados (`verifiedPaidUsd`) solo suman parciales de pagos `VERIFIED`.
  - Si la referencia ya existe para el mismo medio de pago, registra `duplicateReferenceWarning: true` en `AuditLog` y en el aviso a cobranza sin rechazar automáticamente (RF-05).
- `Query.myPayments(skip, take): [Payment!]!` (cliente autenticado; solo pagos propios).
- `Query.payments(filter, skip, take): [Payment!]!` (`payments.payment.read`: `CAJERO`, `GERENTE`, `ADMIN`).
- `Query.pendingPayments(skip, take): [Payment!]!` (`payments.payment.verify` o `payments.payment.read`): cola de pagos `REPORTED`.
- Campos de `Payment` solo para personal (un cliente recibe `null`): `duplicateReference` (otro pago con el mismo medio y referencia, RF-05) y `aiDiscrepancies` (campos que difieren de la extracción IA) con `payments.payment.verify` / `payments.payment.read`; `posSession`, `reportedByUser` y `verifiedByUser` con `payments.payment.read` (y `posSession` también con permisos de cierre de caja).
- `Mutation.verifyPayment(input: VerifyPaymentInput!): Payment` (`payments.payment.verify`):
  - Exige separación de funciones (`reportedBy !== verifier`).
  - Aplica el pago a la orden indicada al reportarlo: un `salePublicId` distinto responde `CONFLICT` (`errors.payments.saleMismatch`). Una orden de contado debe estar `CONFIRMED`.
  - Si el pago supera lo que la orden aún debe (saldo de crédito, o total menos los otros pagos verificados en una orden de contado) responde `CONFLICT` (`errors.payments.amountExceedsBalance`) y no cambia nada: el excedente no se convierte en saldo a favor (decisión conservadora; se rechaza o se corrige el reporte).
  - Bloquea `Sale` y `Partner` (`FOR UPDATE`), realiza `UPDATE ... WHERE status = 'REPORTED'` condicional, recalcula el equivalente USD con `RateService.at(paymentDate)` para pagos en VES (o tasa `1` para USD sin consultar tasa), crea/actualiza `PaymentPartial`, reduce `Sale.balanceDueUsd` y `Partner.currentBalanceUsd` y registra `APPROVE` en `AuditLog`.
- `Mutation.rejectPayment(input: RejectPaymentInput!): Payment` (`payments.payment.reject`):
  - Exige `reason` obligatorio (RN-18), marca el pago `REJECTED` de forma condicional sin alterar saldos, y registra `REJECT` en `AuditLog`.
- `Mutation.extractReceipt(input: ExtractReceiptInput!): ReceiptSuggestion` (AF-04):
  - Con `paymentPublicId`: el cliente sobre su propio pago (uno ajeno responde `NOT_FOUND`) o el personal con `payments.receipt.extract` sobre cualquiera. Se lee solo el comprobante guardado en el pago (otro `receiptImageUrl` responde `VAL-001`).
  - Solo con `receiptImageUrl` (antes de reportar, para precargar el formulario, RF-01): cualquier usuario autenticado; no se guarda nada.
  - La URL debe ser http(s), sin credenciales y de un host de almacenamiento de comprobantes: `RECEIPT_IMAGE_HOSTS` (lista separada por comas) más el host que reciben los clientes para subir archivos, que es el de `STORAGE_PUBLIC_ENDPOINT` si está definido o, si no, el de `STORAGE_ENDPOINT` (misma regla que el firmador de URLs de subida). Con `STORAGE_PUBLIC_ENDPOINT` definido, `STORAGE_ENDPOINT` es la dirección interna de la API y no se permite. Cualquier otro host responde `VAL-001` en `receiptImageUrl` (protección SSRF).
  - Al guardar, el pago se bloquea (`FOR UPDATE`) y se vuelve a leer dentro de la transacción: el `oldValues.aiExtraction` auditado es el que realmente se reemplaza aunque dos extracciones corran a la vez, y si el pago dejó de estar `REPORTED` no se guarda nada.
  - Orquesta el puerto `RECEIPT_EXTRACTION_GATEWAY` con timeout configurable (`RECEIPT_EXTRACTION_TIMEOUT_MS`, 10 s por defecto) y validación estricta de respuesta.
  - Guarda el resultado en `Payment.aiExtraction` solo mientras el pago está `REPORTED` (auditado como `UPDATE` con motivo `RECEIPT_EXTRACTION`), sin modificar `status`, `PaymentPartial` ni saldos (RN-03 / RN-07). Ante error, timeout o respuesta ilegible/malformada devuelve `readable: false` para que continúe la carga manual.
  - Al verificar el pago en AF-03, si los datos finales difieren de `aiExtraction`, se registran las diferencias (`aiDiscrepancies`) en la auditoría.

> Nota: la mutation `reportPayment` de `src/orders/` (GC-05) se mantiene separada para pedidos online con reserva; los abonos a cuenta de crédito usan `reportCreditPayment`.
