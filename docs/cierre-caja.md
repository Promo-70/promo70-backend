# Cierre de caja por moneda y medio de pago (AF-05)

Módulo `src/cash-closing/`. Gestiona el arqueo y cierre de sesiones de caja (`POSSession` / `POSSessionLine`) manteniendo **USD y VES estrictamente separados** (RN-20).

## Cajas y sesiones (POS)

- `Query.posTerminals(isActive, skip, take): [POS!]!` (`pos.pos.read` o `cashclosing.pos.manage`).
- `Mutation.createPos(input: CreatePosInput!): POS` y `Mutation.updatePos(publicId, input: UpdatePosInput!): POS` (`cashclosing.pos.manage`, GERENTE y ADMIN). Código único en mayúsculas; almacén activo. No se cambia el almacén ni se desactiva una caja con una sesión en curso (`CONFLICT` `errors.cashClosing.posInUse`). Auditadas.
- `Mutation.openPosSession(input: { posPublicId }): POSSession` (`pos.posSession.create`, CAJERO y GERENTE): el cajero autenticado abre una sesión en una caja activa. Una caja tiene a lo sumo una sesión en curso (`OPEN` o `CLOSING_CONTROL`) y un cajero también: lo comprueba el servicio con la caja bloqueada y lo respaldan los índices únicos parciales `sesion_caja_abierta_unica` y `sesion_cajero_abierta_unica`. Repetir la apertura de la propia sesión `OPEN` la devuelve; cualquier otra sesión en curso responde `CONFLICT`. Auditada. Su `id` es el `posSessionId` de `createCounterOrder`.
- `Query.myOpenPosSession: POSSession` (la sesión en curso del cajero o `null`) y `Query.posSessions(filter, skip, take)` (`pos.posSession.read` o `cashclosing.report.read`; filtros por caja, cajero, estado y fecha de apertura). Sin `cashclosing.report.read` (un cajero) solo se listan las sesiones propias: el filtro de cajero se fuerza al usuario y pedir las de otro cajero devuelve una lista vacía; gerencia (`cashclosing.report.read`) ve todas.
- El CRUD genérico de `POS`, `POSSession` y `POSSessionLine` no se expone.

## Operaciones GraphQL

- Solo el cajero de la sesión la cierra (`startCashClosing` y `confirmCashClosing`); otro usuario necesita `cashclosing.difference.authorize` (gerencia), si no responde `FORBIDDEN` (`errors.cashClosing.notOwnSession`).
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
