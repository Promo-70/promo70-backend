# RBAC (Control de Acceso Basado en Roles y Permisos)

Este documento resume la arquitectura del motor RBAC de Karsys, la convención de nombres de permisos, cómo agregar reglas y cómo probar cada rol.

## 1. Arquitectura

El control de acceso usa un único motor central (`src/rbac/`):

| Archivo | Responsabilidad |
| --- | --- |
| `src/rbac/public-routes.ts` | Única fuente de verdad de coordenadas GraphQL públicas (`PUBLIC_COORDINATES`) y rutas REST públicas (`PUBLIC_HTTP_ROUTES`). |
| `src/rbac/generated/permissions.ts` | Generado desde el DBML: constantes tipadas `P.<módulo>.<entidad>.<acción>` y `GENERATED_PERMISSIONS`. |
| `src/rbac/generated/rules.ts` | Generado desde el DBML: reglas CRUD (`Query.*` / `Mutation.*`) de todas las tablas no gestionadas por un módulo propio. |
| `src/rbac/rules.ts` | Reglas manuales para módulos propios (`auth`, `catalog`, `price-lists`, `pricing`, `rbac`) y campos sensibles (`Product.costUsd`). |
| `src/rbac/rbac.engine.ts` | Combina `GENERATED_RULES` + `MANUAL_RULES` (detiene el arranque si hay conflictos) y evalúa reglas con comodines. |
| `src/rbac/rbac.guard.ts` | `APP_GUARD` que protege operaciones raíz (`Query.*`, `Mutation.*`), ejecutándose después de `AppAuthenticationGuard`. |
| `src/rbac/rbac.audit.ts` | Audita al arrancar que toda query/mutation tenga regla o sea pública (`WARN` en dev, `Error` en producción). |
| `src/rbac/cache/*` | `PermissionCache` con `RedisPermissionCache` (obligatorio en producción) y `MemoryPermissionCache` (sin `REDIS_URL` en local). |
| `src/rbac/rbac.resolver.ts` | `myPermissions` (cualquier usuario autenticado) y administración RBAC (`rbac.manage`) con invalidación inmediata. |

Los permisos efectivos se cargan **una sola vez por petición** en `ctx.permissions` (un `Set<string>`). Nunca se leen permisos ni roles desde los claims del JWT.

## 2. Convención de permisos y comodines

Formato estándar:

```text
<módulo>.<entidad>.<acción>
```

Acciones CRUD: `read`, `create`, `update`, `delete` (ejemplo: `catalog.product.update`).

Permisos especiales:
- `rbac.manage`: administrar roles y permisos (`roles`, `permissions`, `assignRole`, `revokeRole`, `grantPermission`, `revokePermission`).
- `pricing.cost.read`: leer el campo sensible `Product.costUsd`.

Comodines soportados:
- `*`: concede acceso total (rol `ADMIN`).
- `<módulo>.*`: concede todo dentro de ese módulo (ejemplo: `catalog.*`).
- `*.*.<acción>`: concede esa acción en cualquier código de 3 segmentos (ejemplo: `*.*.read`).

## 3. Errores y campos sensibles

- Sin token o con token inválido: `UNAUTHENTICATED` (mensaje i18n `errors.auth.unauthenticated`).
- Con token y sin permiso en operación raíz: `FORBIDDEN` (mensaje i18n `errors.auth.forbidden`). En desarrollo incluye `extensions.required`; en producción se omite.
- En campos sensibles (`Product.costUsd`):
  - Si el campo admite `null` en GraphQL (`Product.costUsd`), sin permiso devuelve `null` y el resto del producto llega normal.
  - Si el campo es no-nulo (`!`), sin permiso devuelve `FORBIDDEN` con `extensions.field`.

### Listas por relación inversa

Cada tabla expone sus listas inversas como campos: `Partner.sales`, `User.salesAsSeller`, `User.auditLogs`, `Product.saleLines`, etc. Sin regla, cualquiera que pudiera leer el padre leería esa lista completa, aunque la tabla hija no tenga CRUD genérico (`MODULE_OWNED`).

- `pnpm db:generate-graphql` genera `GENERATED_FIELD_RULES` en `src/rbac/generated/rules.ts`. Cada lista inversa exige el permiso de lectura de la tabla hija, el mismo de su consulta raíz. Por ejemplo, `Partner.sales` exige `sales.sale.read` y `Sale.invoices` exige `billing.invoice.read`.
- Quedan abiertas las listas internas de un agregado que entrega su módulo: las que van entre tablas de `MODULE_OWNED` del mismo módulo RBAC (`Sale.saleLines`, `Purchase.purchaseLines`) y las de `AGGREGATE_LISTS` en `scripts/dbml/to-graphql.mjs` (`Sale.stockReservations`, que el cliente ve en sus pedidos).
- Una regla de `src/rbac/rules.ts` con la misma coordenada reemplaza a la generada, sin error de conflicto.
- Los campos hacia el padre (`Sale.customer`, `SaleLine.product`) no llevan regla: devuelven una sola fila ya ligada a lo que se leyó.

## 4. Caché en Redis e invalidación inmediata

- Clave en Redis (tipo `SET`): `rbac:v{version}:user:{publicId}` con TTL `RBAC_CACHE_TTL` (por defecto `600` s).
- `assignRole` y `revokeRole` llaman a `invalidateUser(publicId)` (borra la clave de ese usuario).
- `grantPermission` y `revokePermission` llaman a `invalidateAll()` (incrementa `rbac:version`).
- Si Redis falla, se consulta PostgreSQL automáticamente (nunca concede acceso extra por error) y se emite como máximo 1 `WARN` por minuto.
- `GET /ready` reporta el estado de `database` y `redis`.

## 5. Cómo agregar una tabla nueva o una regla manual

### Tabla nueva en el DBML
1. Agrega la tabla bajo su sección numerada en `docs/database/modelo-datos.dbml`.
2. Ejecuta `pnpm db:generate`.
3. Ejecuta `pnpm db:seed` para insertar los nuevos permisos en la tabla `Permission`.

*(No hace falta editar reglas a mano: `scripts/dbml/to-graphql.mjs` genera `P.*`, `GENERATED_PERMISSIONS` y `GENERATED_RULES`.)*

### Regla manual o campo sensible
1. Abre `src/rbac/rules.ts` y agrega la coordenada GraphQL (`Tipo.campo`):
   ```ts
   'Product.costUsd': ['pricing.cost.read'],
   ```
2. Si el campo sensible debe devolverse como `null` cuando no hay permiso, agrégalo a `SENSITIVE_NULLABLE_FIELDS` en `scripts/dbml/to-graphql.mjs` y ejecuta `pnpm db:generate-graphql`.

## 6. Cómo probar con cada rol

1. Ejecuta los seeds en desarrollo:
   ```bash
   pnpm db:seed
   DEV_SEED_PASSWORD=clave-de-prueba-1 pnpm db:seed:dev
   ```
   *(El seed `db:seed:dev` está bloqueado cuando `NODE_ENV=production`.)*
2. En Bruno (`docs/bruno`), selecciona el entorno del rol (`Admin`, `Gerente`, `Vendedor`, `Catalogo`, `Cajero` o `Almacenista`).
3. Ejecuta **Auth → Login** para guardar `accessToken` en el entorno.
4. Ejecuta **RBAC → My permissions** para ver los permisos efectivos ya expandidos.

Usuarios de prueba creados por `db:seed:dev`:

| Rol | Email | Username |
| --- | --- | --- |
| `ADMIN` | `admin@dev` | `admin` |
| `GERENTE` | `gerente@dev` | `gerente` |
| `VENDEDOR` | `vendedor@dev` | `vendedor` |
| `CATALOGO` | `catalogo@dev` | `catalogo` |
| `CAJERO` | `cajero@dev` | `cajero` |
| `ALMACENISTA` | `almacenista@dev` | `almacenista` |

En tests automatizados:
- Unitarios: usa `withPermissions(codes)` de `src/rbac/testing/rbac-test.helpers.ts`.
- E2E: usa `asUser(codes)` de `src/rbac/testing/rbac-test.helpers.ts` para sobrescribir `RbacService` sin crear roles en la base.
