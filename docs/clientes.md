# Ficha de cliente, vehículos e historial (SC-04)

Módulo `src/customers/`. Reemplaza el CRUD genérico de `ClientCar` (`MODULE_OWNED`, `OWN_PERMISSIONS` y `OWN_READ_PERMISSION: 'customers.profile.read'` en `scripts/dbml/to-graphql.mjs`). `Partner` conserva su módulo y CRUD existente (`src/partners/`).

## Operaciones GraphQL

- `Query.myProfile: CustomerProfile` (cliente autenticado): devuelve su ficha (`partner`, `cars` activos) y campos paginados `purchases(skip, take)` y `claims(skip, take)`.
- `Query.customerProfile(publicId: String!): CustomerProfile`:
  - Personal con `customers.profile.read` (`VENDEDOR`, `CAJERO`, `GERENTE`, `ADMIN`) puede abrir cualquier cliente (`NOT_FOUND` si no existe).
  - Cualquier otro usuario solo puede abrir su propia ficha; otro `publicId` (exista o no) responde `NOT_FOUND`, de modo que la API no revela qué clientes existen (misma regla que pedidos y reclamos). Decisión del equipo; el texto original de RF-03 pedía `FORBIDDEN`.
- `Mutation.saveMyCar(input: SaveMyCarInput!): ClientCar` (cliente autenticado): valida existencia del `Car` en el catálogo, normaliza `licensePlate` y `vin` (mayúsculas sin espacios, RF-05) y rechaza placa duplicada activa del mismo cliente (`CONFLICT`). La comprobación y el alta van en una transacción que bloquea la fila `Partner` del cliente (`FOR UPDATE`): dos altas simultáneas de la misma placa no pasan ambas. El `carId` guardado sirve como filtro directo en `searchByVehicle`.
- `Mutation.updateMyCar(publicId: String!, input: UpdateMyCarInput!): ClientCar` (solo el dueño; el vehículo de otro cliente responde `NOT_FOUND`; un cambio de placa se comprueba con el mismo bloqueo).
- `Mutation.deactivateMyCar(publicId: String!): ClientCar` (solo el dueño, `NOT_FOUND` para otro; marca `isActive = false` sin borrar el registro).
- Ficha y vehículos propios solo requieren sesión: no hay permisos `*.own` (`customers.car.manage.own` se quitó del seed; la propiedad la comprueba el servicio).

## Decisiones pendientes de negocio (RF-04, RF-05, RT-07)
- **Visibilidad financiera en ficha propia (RF-04):** hoy `myProfile.partner` expone `creditLimitUsd` y `currentBalanceUsd` al propio cliente. Pendiente confirmar con negocio si deben ocultarse al cliente final; no se cambió.
- **Unicidad de placa en DB (RF-05):** validada en servicio por cliente activo; si negocio la exige como restricción única en DB, añadir índice `(partner_id, license_plate)` en DBML + migración.
- **Auditoría de lectura de ficha ajena (RT-07):** confirmar si se requiere registrar en `AuditLog` cada consulta de personal sobre `customerProfile`.
