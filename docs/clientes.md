# Ficha de cliente, vehículos e historial (SC-04)

Módulo `src/customers/`. Reemplaza el CRUD genérico de `ClientCar` (`MODULE_OWNED`, `OWN_PERMISSIONS` y `OWN_READ_PERMISSION: 'customers.profile.read'` en `scripts/dbml/to-graphql.mjs`). `Partner` conserva su módulo y CRUD existente (`src/partners/`).

## Operaciones GraphQL

- `Query.myProfile: CustomerProfile` (cliente autenticado): devuelve su ficha (`partner`, `cars` activos) y campos paginados `purchases(skip, take)` y `claims(skip, take)`.
- `Query.customerProfile(publicId: String!): CustomerProfile`:
  - Personal con `customers.profile.read` (`VENDEDOR`, `CAJERO`, `GERENTE`, `ADMIN`) puede abrir cualquier cliente (`NOT_FOUND` si no existe).
  - Un cliente autenticado solo puede abrir su propia ficha; intentar con cualquier otro `publicId` responde `FORBIDDEN` (nunca `NOT_FOUND`, RF-03).
- `Mutation.saveMyCar(input: SaveMyCarInput!): ClientCar` (cliente autenticado): valida existencia del `Car` en el catálogo, normaliza `licensePlate` y `vin` (mayúsculas sin espacios, RF-05) y rechaza placa duplicada activa del mismo cliente (`CONFLICT`). El `carId` guardado sirve como filtro directo en `searchByVehicle`.
- `Mutation.updateMyCar(publicId: String!, input: UpdateMyCarInput!): ClientCar` (solo el dueño).
- `Mutation.deactivateMyCar(publicId: String!): ClientCar` (solo el dueño; marca `isActive = false` sin borrar el registro).

## Decisiones pendientes de negocio (RF-04, RF-05, RT-07)
- **Visibilidad financiera en ficha propia (RF-04):** confirmar qué campos financieros de `Partner` (como `creditLimitUsd`) deben ocultarse al cliente final.
- **Unicidad de placa en DB (RF-05):** validada en servicio por cliente activo; si negocio la exige como restricción única en DB, añadir índice `(partner_id, license_plate)` en DBML + migración.
- **Auditoría de lectura de ficha ajena (RT-07):** confirmar si se requiere registrar en `AuditLog` cada consulta de personal sobre `customerProfile`.
