# Postventa, evaluación y resolución de garantías (SC-01 y SC-02)

Módulo `src/after-sales/`. Reemplaza el CRUD genérico de `WarrantyClaim` (`MODULE_OWNED`, `OWN_PERMISSIONS` y `OWN_READ_PERMISSION` en `scripts/dbml/to-graphql.mjs`).

## Operaciones GraphQL

### Apertura y consulta (SC-01)
- `Mutation.openWarrantyClaim(input: OpenWarrantyClaimInput!): WarrantyClaim` (cliente autenticado sobre ventas propias; personal con `aftersales.claim.create` puede abrir en nombre del cliente)
  - Idempotente por `publicId` (UUIDv7) y serializado mediante `SELECT ... FOR UPDATE` sobre `SaleLine` para evitar que dos reclamos concurrentes superen la cantidad comprada.
  - Exige venta `CONFIRMED`, dentro del plazo `ProductCategory.warrantyCoverageDays` contado desde `Sale.deliveredAt` (o `confirmedAt` si no hubo envío), cantidad disponible positiva descontando reclamos activos (`status != REJECTED`), motivo obligatorio y URLs válidas (`http`/`https`, máximo 10).
  - Crea el expediente en `UNDER_REVIEW` con `claimNumber` correlativo y auditoría `CREATE`.
- `Query.myWarrantyClaims(skip, take): [WarrantyClaim!]!` (expedientes propios del cliente).
- `Query.warrantyClaim(publicId: String!): WarrantyClaim` (propio o con `aftersales.claim.read`).
- `Query.warrantyClaims(status, skip, take): [WarrantyClaim!]!` (`aftersales.claim.read`).
- Campo calculado `WarrantyClaim.statusLabel`: texto en español de la etapa (`En revisión`, `En custodia`, `Aprobado`, `Rechazado`, `Resuelto`).

### Recepción, evaluación y resolución (SC-02)
- `Mutation.receiveWarrantyItem(input: ReceiveWarrantyItemInput!): WarrantyClaim` (`aftersales.claim.receive`, roles `ALMACENISTA` y `GERENTE`)
  - Transición `UNDER_REVIEW → IN_CUSTODY`. Idempotente por `pickingPublicId`.
  - Delega la entrada en custodia a `ReceivingService.receiveReturnInTx` (`StockPicking` `INCOMING_RETURN`, motivo `WARRANTY_CUSTODY`, destino `StockLocation` tipo `CUSTODY`, condición `IN_CUSTODY`): incrementa `Product.qtyInCustody` y nunca toca `Product.qtyAvailable`.
- `Mutation.evaluateWarrantyClaim(input: EvaluateWarrantyClaimInput!): WarrantyClaim` (`aftersales.claim.evaluate`, rol `GERENTE`)
  - Registra `verifiedTechnicalCause` y `evaluatedBy` mientras el expediente está en `IN_CUSTODY`, sin modificar `customerDeclaredReason` (RN-12).
- `Mutation.resolveWarrantyClaim(input: ResolveWarrantyClaimInput!): WarrantyClaim` (`aftersales.claim.resolve`, rol `GERENTE`)
  - Transiciones permitidas: `IN_CUSTODY → APPROVED → RESOLVED` (`CREDIT_NOTE` / `REPLACEMENT`) o `IN_CUSTODY → REJECTED`.
  - Bloquea la fila de `WarrantyClaim` (`FOR UPDATE`). Idempotente por `creditNotePublicId`.
  - Con `CREDIT_NOTE`, invoca `CancelSaleService.issueWarrantyCreditNoteInTx` (reutilizando GC-10): emite `Invoice` `NC` con `parentId` = comprobante original `FC`, `warrantyClaimId` = expediente, conserva `Invoice.rate` y `rateId` de la venta original (RN-13) y actualiza `Partner.currentBalanceUsd`.
  - Audita con `APPROVE` (resoluciones aprobadas) o `REJECT` (rechazos) con `reason = resolutionNotes` (RN-18).

## Decisiones pendientes de negocio (RF-05, RF-06, RF-07)
- **Destino físico de la pieza tras rechazo o evaluación (RF-05 / RF-06):** pendiente definir por causa comprobada si la pieza pasa a ubicación `DAMAGED`, vuelve a disponible o se devuelve al cliente.
- **Descarga de inventario en `REPLACEMENT` (RF-07):** pendiente confirmar si genera una venta de importe cero o un movimiento interno.
