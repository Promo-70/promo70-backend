# Postventa y expedientes de garantía (SC-01)

Módulo `src/after-sales/`. Reemplaza el CRUD genérico de `WarrantyClaim` (`MODULE_OWNED` y `OWN_PERMISSIONS` en `scripts/dbml/to-graphql.mjs`).

## Operaciones GraphQL

- `Mutation.openWarrantyClaim(input: OpenWarrantyClaimInput!): WarrantyClaim` (cliente autenticado sobre ventas propias; personal con `aftersales.claim.create` puede abrir en nombre del cliente)
  - Idempotente por `publicId` (UUIDv7) y serializado mediante `SELECT ... FOR UPDATE` sobre `SaleLine` para evitar que dos reclamos concurrentes superen la cantidad comprada.
  - Exige venta `CONFIRMED`, dentro del plazo `ProductCategory.warrantyCoverageDays` contado desde `Sale.deliveredAt` (o `confirmedAt` si no hubo envío), cantidad disponible positiva descontando reclamos activos (`status != REJECTED`), motivo obligatorio y URLs válidas (`http`/`https`, máximo 10).
  - Crea el expediente en `UNDER_REVIEW` con `claimNumber` correlativo y auditoría `CREATE`.
- `Query.myWarrantyClaims(skip, take): [WarrantyClaim!]!` (expedientes propios del cliente).
- `Query.warrantyClaim(publicId: String!): WarrantyClaim` (propio o con `aftersales.claim.read`).
- `Query.warrantyClaims(status, skip, take): [WarrantyClaim!]!` (`aftersales.claim.read`).
- Campo calculado `WarrantyClaim.statusLabel`: texto en español de la etapa (`En revisión`, `En custodia`, `Aprobado`, `Rechazado`, `Resuelto`).
