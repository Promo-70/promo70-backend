# Reglas de límite de crédito y términos de pago (AF-01)

Módulo `src/credit/`. Controla el límite de crédito en USD (`Partner.creditLimitUsd`), la condición de pago (`PaymentTerm` / `PaymentTermLine`) y la validación atómica al confirmar ventas a crédito en mostrador (`GC-03`).

## Operaciones GraphQL

- `Mutation.setCustomerCredit(input: SetCustomerCreditInput!): Partner` (`credit.limit.update`)
  - Solo aplica a partners de tipo `CUSTOMER` o `BOTH` (`CONFLICT` con `errors.credit.notACustomer` en caso contrario).
  - Es la única vía para cambiar el límite y la condición de pago de un cliente existente: `updatePartner` los rechaza (`VAL-001`).
  - `creditLimitUsd` debe ser `>= 0` (con hasta 2 decimales; `0` equivale a sin crédito).
  - `reason` es obligatorio (RN-18) y se registra junto con `oldValues` y `newValues` en `AuditLog` dentro de la misma transacción.
- `Query.creditStatus(partnerPublicId: String!): CustomerCreditStatus` (`credit.status.read`)
  - Devuelve `creditLimitUsd`, `currentBalanceUsd`, `availableCreditUsd` y resumen del `paymentTerm` activo (`maxDaysDue`).
- `Mutation.confirmCounterOrder(publicId, isCredit, creditOverride)` (`sales.order.confirm`, y `credit.limit.override` si se envía `creditOverride`):
  - Solo se financia lo que no se pagó en caja: el monto validado contra el límite, el `Sale.balanceDueUsd` y lo que crece el saldo del cliente es `totalUsd` menos los pagos registrados en la orden. Una orden ya pagada por completo no admite `isCredit` (`VAL-001` en `isCredit`).
  - Un cliente inactivo no admite ventas a crédito (`CONFLICT` en `customerId`, `errors.credit.inactiveCustomer`).
  - Cuando `isCredit = true`, `CreditService.assertWithinLimit` adquiere `SELECT ... FOR UPDATE` sobre la fila de `Partner` dentro de la transacción de confirmación (RT-04), evitando que dos confirmaciones simultáneas superen el límite.
  - Calcula `Sale.dueDate` usando el mayor `daysDue` de las líneas del `PaymentTerm` sobre el día calendario de Caracas (`UTC-4`).
  - Si `currentBalanceUsd + montoFinanciado > creditLimitUsd`:
    - Sin `creditOverride`: responde `CREDIT_LIMIT_EXCEEDED` con `extensions.details: { limitUsd, balanceUsd, excessUsd }`.
    - Con `creditOverride.decision = EXTEND` (requiere `credit.limit.override` y `reason`): amplía `creditLimitUsd`, actualiza `currentBalanceUsd`, guarda `Sale.creditOverrideBy` / `Sale.creditOverrideReason` y registra `APPROVE` en `AuditLog`.
    - Con `creditOverride.decision = REJECT` (requiere `credit.limit.override` y `reason`): revierte la confirmación (sin mover stock ni saldo), persiste la decisión `REJECT` en `AuditLog` y devuelve `CREDIT_LIMIT_EXCEEDED`.

## Permisos RBAC

- `credit.limit.update`: `GERENTE`, `ADMIN` (`*`)
- `credit.limit.override`: `GERENTE`, `ADMIN` (`*`)
- `credit.status.read`: `VENDEDOR`, `CAJERO`, `GERENTE`, `ADMIN` (`*`)
