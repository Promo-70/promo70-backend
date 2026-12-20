# Tasa oficial, precio en dos monedas y permisos de precio (GC-01, GC-02)

## Qué hace

La API guarda la tasa oficial USD a VES del BCV y la usa para mostrar los precios en bolívares. El módulo vive en `src/pricing/`.

- **`RateService`** es el único lugar que lee o escribe la tabla `Rate`:
  - `current()` da la tasa vigente: la de `effective_date` más reciente que no esté en el futuro.
  - `at(fecha)` da la tasa vigente en esa fecha.
  - `register()` registra una tasa nueva.
  - La búsqueda pública (`src/stock`) toma la tasa de aquí.
- **Carga y corrección manual:** si la página del BCV se cae o cambia, el usuario con permiso registra la tasa del día con `registerRate`. Con `updateRate` y `deleteRate` corrige o borra una tasa mal escrita o mal leída.
  - Solo se puede corregir o borrar una tasa que ninguna venta, compra, factura ni pago use todavía; si ya se usó, la respuesta es `CONFLICT` y hay que registrar una tasa nueva. Así un documento confirmado conserva la tasa con la que se hizo.
  - No existen las mutations genéricas de la tabla: estas operaciones validan y auditan.
- **Una tasa por fecha:**
  - Si llega el mismo valor para una fecha ya registrada, se devuelve la tasa existente (`created: false`).
  - Si llega otro valor para esa fecha, la respuesta es `CONFLICT` sobre `effectiveDate`.
  - El índice único `tasa_fecha_unica` respalda la regla.
- **Auditoría:** cada alta, corrección y borrado escribe su fila en `AuditLog` (usuario, fecha, valor anterior y nuevo) en la misma transacción. Si la auditoría falla, el cambio no se guarda.
- **Base de datos:** la migración `20261220170000_tasa_solo_insercion` agrega dos CHECK (`tasa_positiva`, `tasa_monedas_distintas`) y el índice único. Se aplicó en Dev, donde no había filas que los violaran.

## Lectura automática desde el BCV

- **Fuente:** la página principal del BCV (https://www.bcv.org.ve/).
  - **Valor:** el `<strong>` dentro del bloque `id="dolar"`. Viene con punto de miles y coma decimal (`947,40280000`) y se guarda con 6 decimales (`947.402800`).
  - **Fecha:** la "Fecha Valor" (`<span property="dc:date" content="2026-12-21T00:00:00-04:00">`). El BCV publica en la tarde la tasa del próximo día hábil, así que esa fecha suele ser mañana: la tasa queda guardada y entra en vigor a las 00:00 de ese día.
- **Cuándo se lee:** cada hora, de 8:00 a 22:00 (hora de Caracas), y una vez al arrancar (`BcvRateScheduler`, con `@nestjs/schedule`).
  - Las lecturas que encuentran la tasa ya guardada no cambian nada.
  - Si la página no responde o cambió su estructura, se registra un aviso en el log, no se guarda nada y sigue vigente la última tasa.
- **Quién firma:** las tasas automáticas las registra el usuario `sistema`, que crea el seed. Ese usuario no tiene contraseña ni roles, así que no puede iniciar sesión.
- **Varias instancias:** cada instancia ejecuta la tarea. Un candado por fecha y el índice único mantienen una sola fila.
- **Desactivar:** `BCV_SYNC_ENABLED=false`. Con `NODE_ENV=test` está siempre desactivada.
- **Certificado TLS:** el servidor del BCV no envía su certificado intermedio (Sectigo OV R36), y Node rechaza la conexión con `UNABLE_TO_VERIFY_LEAF_SIGNATURE`.
  - La solución es agregar ese certificado público a las raíces de Node (`src/pricing/bcv-ca.ts`). La verificación TLS sigue completa: no se desactiva.
  - El certificado vence en 2036. Si el BCV cambia de emisor, hay que reemplazarlo.

## API

| Operación | Acceso | Uso |
|---|---|---|
| `currentRate` | Pública | Valor y fecha de la tasa vigente |
| `rates(skip, take)` | `pricing.rate.read` | Historial, incluidas las tasas futuras |
| `registerRate(input)` | `pricing.rate.register` | Carga manual: `rateValue`, `effectiveDate` opcional y `publicId` opcional (idempotencia) |
| `syncBcvRate` | `pricing.rate.register` | Fuerza la lectura del BCV ahora |
| `updateRate(id, input)` | `pricing.rate.update` | Corrige `rateValue` o `effectiveDate` de una tasa no usada |
| `deleteRate(id)` | `pricing.rate.delete` | Borra una tasa no usada |

GERENTE y ADMIN tienen estos permisos.

## Precio y costo de un repuesto

- Cambiar `priceUsd` en `updateProduct` exige `pricing.price.update`. Cambiar `costUsd` exige `pricing.cost.update`. Sin el permiso, la respuesta es `FORBIDDEN` con `extensions.field`.
- Enviar el mismo valor que ya tiene el repuesto no cuenta como cambio. Así siguen funcionando los formularios que envían todos los campos.
- El cambio queda en `AuditLog` con el valor anterior y el nuevo (SE-03).
- GERENTE y ADMIN tienen estos permisos; CATALOGO y VENDEDOR no.
- **Por confirmar con negocio:** el precio inicial al crear un repuesto solo exige `catalog.product.create`, para que CATALOGO pueda dar de alta repuestos. También falta definir quién es la persona responsable comercial.

## Precio en dos monedas (GC-02)

`PricingService` (src/pricing) calcula el precio de un repuesto. La query pública `productPrice(productId, quantity)` lo expone.

- **Lista de precios**, según la nota de PriceList del modelo de datos:
  1. Visitante, o usuario sin Partner: `Product.priceUsd`. Cliente: la lista de su Partner (`price_list_id`) o, si no tiene, la de su `customer_category`. Solo cuentan las listas activas y vigentes; si ninguna aplica, `Product.priceUsd`.
  2. Regla del producto con el mayor `min_qty` que no supere la cantidad.
  3. Si no hay, regla de la categoría más cercana del árbol (la propia y luego sus padres, leídos con un CTE recursivo) con el mayor `min_qty` aplicable.
  4. Si no hay, `Product.priceUsd` ajustado por el `default_adjustment_pct` de la lista.
  - Una regla con `fixed_price_usd` usa ese precio; una con `adjustment_pct` lo aplica sobre `Product.priceUsd`. Redondeo a 2 decimales, mitad hacia arriba.
- **Conversión única:** `toQuote` (src/pricing/pricing.rules.ts) es la única conversión de USD a VES: `ves = usd × tasa`, a 2 decimales. La búsqueda pública de src/stock también la usa. Devuelve `rateValue` para que la venta lo congele (GC-03).
- **Sin precio:** si el precio da 0, la respuesta trae `quoteRequired: true`, ningún importe y `quoteMessage` pidiendo cotización. **Sin tasa:** solo el USD; no se inventa una tasa.
- **Sin caché:** una tasa nueva se ve en la siguiente consulta.
- **Sesión opcional:** `productPrice` es pública. Si llega un token, se autentica para aplicar la lista del cliente; un token inválido o vencido responde `UNAUTHENTICATED`. Esto se declara en `OPTIONAL_AUTH_COORDINATES` (src/rbac/public-routes.ts).
- **Búsqueda pública:** muestra `Product.priceUsd`, sin aplicar la lista del cliente, porque es pública y no lee la sesión.
- **Por confirmar con negocio:** si existe una lista PUBLICO para los visitantes; hoy se usa `Product.priceUsd`.

## Fuera de alcance

- Congelar la tasa al confirmar una venta: GC-03. La venta ya guarda `exchange_rate_ves` y sus importes, y este módulo no los recalcula. La prueba que lo comprueba queda para cuando exista el flujo de ventas.
