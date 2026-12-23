# Importación por plantillas (PL-19)

El módulo `src/imports/` carga datos masivos desde plantillas CSV. Ningún dato se escribe hasta que un responsable aprueba la carga. La fase 1 cubre `PRODUCTS`; `CARS`, `COMPATIBILITIES`, `PARTNERS` y `PRICES` (fase 2) e `INITIAL_STOCK` (fase 3) se agregan como estrategias nuevas.

## Flujo

1. **Plantilla:** `importTemplate(importType)` devuelve las columnas (nombre, si es obligatoria y descripción) y un CSV con el encabezado y una fila de ejemplo.
2. **Carga del archivo:** `requestImportUpload(contentLength)` entrega un `PUT` prefirmado de 15 minutos. El archivo queda en `imports/pending/` del mismo bucket que las fuentes técnicas (R2, o MinIO en desarrollo).
3. **Validación y simulación:** `createImportBatch({ importType, fileKey })` registra el lote en `VALIDATING` y valida todas las filas sin escribir nada:
   - Con errores, el lote queda `REJECTED` con el reporte por fila y columna en `error_report` (`row`, `field`, `reason`). El campo `errors` lo devuelve paginado y con el mensaje en el idioma de la petición.
   - Sin errores, queda `READY` con la simulación en `summary`: registros a crear y a actualizar, por ejemplo `{ "Product": { "create": 3, "update": 1 } }`.
4. **Aprobación:** `approveImportBatch(id, reason)` solo desde `READY`. El motivo es obligatorio (RN-18): sin él, `VAL-001` en `reason`. En una sola transacción (`IMPORT_TRANSACTION_TIMEOUT_MS`):
   - vuelve a validar las filas contra los datos actuales;
   - pasa el lote a `APPROVED` con `approved_by`, escribe todas las filas y lo pasa a `IMPORTED` con `imported_at`;
   - registra en `AuditLog` la aprobación (`APPROVE`, con el motivo) y la importación (`IMPORT`).
   Si una fila falla al escribir, no se escribe nada. Si los datos cambiaron y una fila ya no pasa, el lote vuelve a `REJECTED` con el reporte nuevo.
5. **Rechazo:** `rejectImportBatch(id, reason)` desde `READY`, con motivo obligatorio y auditado.

## Reglas

- **Formato:** UTF-8, separador coma, encabezado en la primera línea, comillas dobles para valores con coma, comillas o saltos de línea. Se aceptan BOM y finales CRLF o LF; las líneas vacías se ignoran. La fila 1 es el encabezado, así que los errores usan la línea real del archivo.
- **Límites:** `IMPORT_MAX_BYTES` (10 MiB por defecto) y el parámetro `IMPORT_MAX_ROWS` (5000 filas por defecto, de 1 a 50000).
- **Sin duplicados:** cada fila se ubica por su clave natural (`internal_sku` en productos, sin distinguir mayúsculas), así que importar dos veces las mismas filas actualiza en vez de duplicar. Además, el SHA-256 del archivo queda en `file_hash` y un archivo ya importado se rechaza con `CONFLICT`.
- **Referencias:** se leen con una consulta por tipo para todo el archivo, no fila por fila.

## PRODUCTS

| Columna | Obligatoria | Regla |
|---|---|---|
| `internal_sku` | sí | Hasta 100 caracteres; se guarda en mayúsculas. Repetido en el archivo: `DUPLICATE` |
| `oem_code` | sí | Hasta 100 caracteres; mayúsculas |
| `name` | sí | Hasta 250 caracteres |
| `description` | no | Texto libre |
| `category_slug` | sí | Slug de una categoría existente |
| `unit_code` | sí | Código de una unidad de medida existente |
| `manufacturer` | sí | Nombre de un fabricante existente |
| `tax_code` | no | Código de un impuesto existente |
| `fitment_type` | no | `SPECIFIC` (por defecto) o `UNIVERSAL` |
| `price_usd` | sí | Decimal con hasta 2 decimales y punto como separador |
| `cost_usd` | no | Igual que el precio |
| `is_active` | no | `true`/`false`, `si`/`no`, `1`/`0`; por defecto `true` |

En un SKU que ya existe, las columnas opcionales vacías conservan el valor actual. Cambiar el precio o el costo de un producto existente exige `pricing.price.update` o `pricing.cost.update` a quien carga el archivo (`FORBIDDEN` en la fila). Pasar a `UNIVERSAL` un producto con compatibilidades responde `CONFLICT`, como en el catálogo.

## Permisos

| Operación | Permiso | Roles |
|---|---|---|
| `importBatches`, `importBatch` | `imports.batch.read` | ADMIN, GERENTE, CATALOGO, ALMACENISTA |
| `importTemplate`, `requestImportUpload` | `imports.batch.create` | ADMIN, GERENTE, CATALOGO, ALMACENISTA |
| `createImportBatch` | `imports.batch.create` y `imports.<tipo>.create` | PRODUCTS, CARS, COMPATIBILITIES, PRICES: CATALOGO; PARTNERS: GERENTE; INITIAL_STOCK: ALMACENISTA |
| `approveImportBatch`, `rejectImportBatch` | `imports.batch.approve` | ADMIN, GERENTE |

El CRUD genérico de `ImportBatch` ya no existe.

## Pendiente con negocio

- Columnas finales de cada plantilla.
- Separación entre quien carga y quien aprueba (RN-26): hoy la impone el rol, porque CATALOGO no aprueba. GERENTE puede cargar socios y aprobar su propia carga.
