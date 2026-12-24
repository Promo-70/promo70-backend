# Postventa, evaluación y resolución de garantías (SC-01 y SC-02)

Módulo `src/after-sales/`. Reemplaza el CRUD genérico de `WarrantyClaim` (`MODULE_OWNED`, `OWN_PERMISSIONS` y `OWN_READ_PERMISSION` en `scripts/dbml/to-graphql.mjs`).

## Operaciones GraphQL

### Apertura y consulta (SC-01)
- `Mutation.openWarrantyClaim(input: OpenWarrantyClaimInput!): WarrantyClaim` (cliente autenticado sobre ventas propias; personal con `aftersales.claim.create` puede abrir en nombre del cliente)
  - Idempotente por `publicId` (UUIDv7). Bloquea primero la `Sale` y luego la `SaleLine` (`SELECT ... FOR UPDATE`, el mismo orden que la anulación GC-10) y vuelve a leer el estado de la venta tras el bloqueo: dos reclamos concurrentes no superan la cantidad comprada y un reclamo no se abre sobre una venta que se está anulando.
  - Una línea de venta de otro cliente responde `NOT_FOUND`, igual que una inexistente (no revela que existe).
  - Exige venta `CONFIRMED`, dentro del plazo `ProductCategory.warrantyCoverageDays` contado desde `Sale.deliveredAt` (o `confirmedAt` si no hubo envío), cantidad disponible positiva descontando reclamos activos (`status != REJECTED`), motivo obligatorio y URLs válidas (`http`/`https`, máximo 10).
  - Crea el expediente en `UNDER_REVIEW` con `claimNumber` correlativo y auditoría `CREATE`.
- `Query.myWarrantyClaims(skip, take): [WarrantyClaim!]!` (expedientes propios del cliente).
- `Query.warrantyClaim(publicId: String!): WarrantyClaim` (propio o con `aftersales.claim.read`; el de otro cliente responde `NOT_FOUND`).
- `WarrantyClaim.evaluatedByUser` exige `aftersales.claim.read`: el cliente que lee su expediente recibe `null` (no ve qué empleado evaluó).
- Los expedientes y vehículos propios solo requieren sesión; no hay permisos `*.own` (el servicio comprueba la propiedad).
- `Query.warrantyClaims(status, skip, take): [WarrantyClaim!]!` (`aftersales.claim.read`).
- Campo calculado `WarrantyClaim.statusLabel`: texto en español de la etapa (`En revisión`, `En custodia`, `Aprobado`, `Rechazado`, `Resuelto`).

### Recepción, evaluación y resolución (SC-02)

Estados: `UNDER_REVIEW → IN_CUSTODY → APPROVED → RESOLVED`, `IN_CUSTODY → REJECTED` o `UNDER_REVIEW → REJECTED` (la pieza nunca llegó completa). Cada paso se guarda y se audita.

- `Mutation.receiveWarrantyItem(input: ReceiveWarrantyItemInput!): WarrantyClaim` (`aftersales.claim.receive`, roles `ALMACENISTA` y `GERENTE`)
  - Delega la entrada en custodia a `ReceivingService.receiveReturnInTx` (`StockPicking` `INCOMING_RETURN`, motivo `WARRANTY_CUSTODY`, destino `StockLocation` tipo `CUSTODY` o `DAMAGED`): incrementa `Product.qtyInCustody` (o `qtyDamaged`) y nunca toca `Product.qtyAvailable`.
  - `qty` opcional (> 0, hasta 3 decimales): unidades recibidas ahora; por defecto todas las pendientes. Más que lo pendiente responde `CONFLICT` en `qty`.
  - El expediente pasa a `IN_CUSTODY` solo cuando se recibieron todas las unidades reclamadas; con una recepción parcial sigue en `UNDER_REVIEW`.
  - Idempotente por `pickingPublicId`; un `pickingPublicId` de otro documento responde `CONFLICT`.
  - `Mutation.receiveReturn` (SE-07) aplica la misma regla: si recibe todas las unidades del reclamo, también lo pasa a `IN_CUSTODY` (`ReceivingService.syncClaimCustody`). Ambos caminos cuentan las mismas recepciones.
- `Mutation.evaluateWarrantyClaim(input: EvaluateWarrantyClaimInput!): WarrantyClaim` (`aftersales.claim.evaluate`, rol `GERENTE`)
  - Registra `verifiedTechnicalCause` y `evaluatedBy` mientras el expediente está en `IN_CUSTODY` (en otro estado: `CONFLICT` en `status`), sin modificar `customerDeclaredReason` (RN-12).
- `Mutation.resolveWarrantyClaim(input: ResolveWarrantyClaimInput!): WarrantyClaim` (`aftersales.claim.resolve`, rol `GERENTE`)
  - Exige la evaluación previa (`verifiedTechnicalCause`); sin ella responde `CONFLICT` en `verifiedTechnicalCause`. Única excepción: el rechazo de un expediente en `UNDER_REVIEW` (ver abajo).
  - Exige venta `CONFIRMED`: una venta anulada (GC-10) no recibe decisión (`CONFLICT` en `claimPublicId`). Los errores de la NC (venta no confirmada, sin `FC` o sin línea del producto en la `FC`) también responden `CONFLICT` en `claimPublicId`.
  - Bloquea primero la `Sale` y luego el `WarrantyClaim` (mismo orden que la anulación), todo en una transacción: si un paso falla, nada queda (ni estado, ni NC, ni movimiento).
  - Aprobación (`CREDIT_NOTE` / `REPLACEMENT`): guarda `APPROVED` (auditoría `APPROVE`, `reason = resolutionNotes`), ejecuta la resolución y guarda `RESOLVED` con `resolvedAt` (auditoría `UPDATE` con lo ejecutado).
    - `CREDIT_NOTE`: `CancelSaleService.issueWarrantyCreditNoteInTx` emite `Invoice` `NC` con `parentId` = `FC` original, `warrantyClaimId` = expediente, `rate` y `rateId` de la `FC` (RN-13). El importe sale de la línea de la `FC` del producto (prorrateada por unidad, con su IVA); si no existe, `CONFLICT`. Venta a crédito: baja `Sale.balanceDueUsd` y `Partner.currentBalanceUsd` por `min(NC, saldo pendiente de la venta)`; venta de contado: no toca saldos. Idempotente por `creditNotePublicId`; otro id sobre un expediente resuelto responde `CONFLICT`.
    - `REPLACEMENT`: entrega una unidad nueva por cada unidad reclamada desde stock `AVAILABLE` libre (no reservado) del almacén que recibió la pieza, con un `StockPicking` `OUTGOING_WARRANTY` (`REEMP-<claimNumber>`, motivo `WARRANTY_REPLACEMENT`, costo `Product.costUsd`) hacia la ubicación virtual de clientes. Sin stock suficiente: `CONFLICT` en `resolutionType`, nada cambia.
    - En ambos casos la pieza en custodia pasa a la ubicación `DAMAGED` del almacén (`INTERNAL_TRANSFER` `BAJA-<claimNumber>`, motivo `WARRANTY_SCRAP`, condición `DAMAGED`); nunca vuelve a disponible. Sin ubicación `DAMAGED` activa: `CONFLICT`.
  - Rechazo (`REJECTED`): guarda `REJECTED` (auditoría `REJECT`, `reason = resolutionNotes`, RN-18) y devuelve la pieza al cliente: `StockPicking` `OUTGOING_WARRANTY` (`DEVCLI-<claimNumber>`, motivo `WARRANTY_RETURN`) desde la custodia hacia la ubicación virtual de clientes.
  - Rechazo sin custodia (`UNDER_REVIEW → REJECTED`): cierra un expediente cuya pieza nunca llegó o llegó solo en parte (el cliente desistió o no la entregó). No exige evaluación (no hay pieza que evaluar); `resolutionNotes` registra el motivo y la auditoría `REJECT` lleva `withoutCustody: true`. Las unidades que sí llegaron vuelven al cliente igual que en el rechazo normal; si no llegó ninguna, no hay movimiento. La cantidad queda libre para un nuevo reclamo (SC-01 solo cuenta reclamos no rechazados). Sin este paso el expediente no podría cerrarse nunca y su venta no podría anularse. `CREDIT_NOTE` y `REPLACEMENT` siguen exigiendo `IN_CUSTODY` y evaluación.
  - Repetir la misma decisión (mismo tipo y mismas notas) sobre un expediente cerrado devuelve el expediente sin repetir movimientos; otra decisión responde `CONFLICT`. Los reintentos por conflicto de serialización (`P2034`/`40001`/`40P01`) los hace `TransactionService`.

### Relación con la anulación de la venta (GC-10)
- Una venta con un reclamo abierto (`UNDER_REVIEW`, `IN_CUSTODY` o `APPROVED`) no se anula: `CONFLICT` en `salePublicId`. Primero se resuelve el reclamo.
- Si la venta tiene reclamos resueltos con NC, la anulación no devuelve a `AVAILABLE` las unidades acreditadas (ya salieron por el reclamo) y su NC acredita solo lo cobrado que la NC de garantía no acreditó: `min(cobrado, total − NC de garantía − saldo pendiente)`.
- La NC de anulación y las de garantía son documentos distintos: un `creditNotePublicId` de una NC de garantía no sirve para la anulación (`CONFLICT`).
- Un expediente en `UNDER_REVIEW` cuya pieza no llega bloquea la anulación hasta que se rechaza (rechazo sin custodia, arriba).

### Datos anteriores a esta regla (limpieza única en Dev)
Antes de esta corrección una venta podía anularse con un reclamo abierto. Ese expediente ya no puede resolverse ni rechazarse (la resolución exige venta `CONFIRMED`) y, si tenía unidades en custodia, siguen ahí. Solo existen en la base Dev (el módulo no llegó a `Dev` ni a producción), por lo que no se abrió un camino en la API: devolver la pieza al cliente de una venta anulada y reembolsada sería incorrecto, y la anulación de entonces ya devolvió esas unidades a `AVAILABLE`. Para detectarlos:

```sql
SELECT c.claim_number, c.status, s.order_number
FROM "WarrantyClaim" c JOIN "Sale" s ON s.id = c.sale_id
WHERE s.status = 'CANCELLED' AND c.status IN ('UNDER_REVIEW', 'IN_CUSTODY', 'APPROVED');
```

Limpieza única (manual, con un responsable): ajustar a cero la custodia de esas unidades con un ajuste de inventario (`adjust`, motivo de merma) y cerrar el expediente como `REJECTED` con una nota de limpieza, registrando el cambio en la auditoría. No se automatiza.

## Decisiones pendientes de negocio (RF-05, RF-06, RF-07)
Se aplicó la opción conservadora mientras negocio decide:
- **Pieza rechazada (RF-05):** se devuelve al cliente (`OUTGOING_WARRANTY`). Pendiente si alguna causa justifica darla de baja.
- **Pieza aprobada (RF-06):** pasa a `DAMAGED`; nunca vuelve a disponible. Pendiente si alguna causa comprobada permite reintegrarla al stock.
- **Reemplazo (RF-07):** movimiento de salida `OUTGOING_WARRANTY` a costo, sin venta de importe cero. Pendiente confirmar si negocio prefiere una venta de importe cero.
