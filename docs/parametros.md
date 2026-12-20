# Parámetros del negocio (PL-17)

El módulo `src/system-parameters/` gobierna la tabla `SystemParameter`.

- **Catálogo de claves:** `system-parameters.rules.ts` declara cada clave con su tipo, su validación, su descripción y su valor inicial. La API no crea claves: una clave fuera del catálogo responde `VAL-001` en `key`. El CRUD genérico de la tabla ya no existe.
- **Lectura para los servicios:** `SystemParameterService.get(key)` devuelve el valor tipado: `number` para INT, `Prisma.Decimal` para DECIMAL y un objeto para JSON. No pide permiso y lee la base en cada uso, sin caché. Si falta la clave (seed sin correr), responde `NOT_FOUND`.
- **Solo afecta lo nuevo:** cada módulo lee el valor una vez al crear su registro y lo copia en él. Por ejemplo, la vigencia de una cotización queda en `Sale.valid_until` y el vencimiento de una reserva en la propia reserva. Un cambio posterior no los recalcula.
- **Cambio:** `updateSystemParameter(key, value, reason)` exige `security.systemParameter.update`.
  - El motivo es obligatorio.
  - El cambio y su fila en `AuditLog` (valor anterior, valor nuevo, usuario y motivo) se guardan en una sola transacción. Si la auditoría falla, el cambio no se guarda.
  - Enviar el mismo valor no escribe nada.
- **Lectura:** `systemParameters` y `systemParameter(key)` exigen `security.systemParameter.read`. GERENTE tiene lectura y cambio; ADMIN tiene todo.
- **Garantía por categoría (RN-11):** se cambia solo con `updateProductCategory`. Cambiar `warrantyCoverageDays` exige `security.systemParameter.update`, porque es una regla del negocio. Con el rol de catálogo se puede editar el resto de la categoría. La validación (entero ≥ 0) y la auditoría vienen de SE-03.
- **Seed:** inserta las claves que falten con su valor inicial y actualiza solo el tipo y la descripción. Se puede correr varias veces sin pisar los valores cambiados.

## Valores iniciales (por confirmar con negocio)

| Clave | Tipo | Regla | Inicial |
|---|---|---|---|
| `QUOTE_VALIDITY_DAYS` | INT | 1 a 365 | 15 |
| `RESERVATION_TTL_MINUTES` | INT | 1 a 10080 | 60 |
| `CASH_DIFF_TOLERANCE_USD` | DECIMAL | ≥ 0, 2 decimales | 1.00 |
| `CASH_DIFF_TOLERANCE_VES` | DECIMAL | ≥ 0, 2 decimales | 50.00 |
| `BUSINESS_CONTACT_INFO` | JSON | `phone`, `email` y `address`, todos llenos | valores de ejemplo |
| `OFFLINE_MAX_TTL_HOURS` | INT | 1 a 720 | 72 |
| `PURCHASE_APPROVAL_LIMIT_USD` | DECIMAL | 0 o más, 2 decimales (0 = sin límite) | 0.00 |

También queda por confirmar si el motivo es obligatorio en todos los cambios.
