# Seguridad HTTP, límites y observabilidad

Protecciones de la API ante abuso y la telemetría de producción. Las variables están en `.env.example`
y se validan al arrancar (`src/security/security.config.ts`): un valor inválido detiene la aplicación.

## Rate limiting (`@nestjs/throttler`)

- Guard global `GqlThrottlerGuard` (`src/security`), registrado después de la autenticación y de RBAC,
  así que ya conoce al usuario.
- Cada campo raíz de GraphQL (`Query.*`, `Mutation.*`) cuenta un intento. Los contadores van por usuario
  (`user:<publicId>`) o, sin sesión, por dirección IP. Son globales para toda la API, no por resolver.
- Dos ventanas de `RATE_LIMIT_TTL` (60 s por defecto):

| Ventana | Límite | Clave | Aplica a |
| --- | --- | --- | --- |
| `default` | `RATE_LIMIT_MAX` (600) | usuario o IP | toda la API |
| `auth` | `RATE_LIMIT_AUTH_MAX` (20) | IP | `login`, `register`, `verifyEmail`, `resendVerificationEmail`, `requestPasswordReset`, `resetPassword` |

- Al pasarse, GraphQL responde `extensions.code = TOO_MANY_REQUESTS` con `extensions.retryAfterSeconds`
  y la cabecera `Retry-After` (`Retry-After-auth` en la ventana `auth`). Las cabeceras
  `X-RateLimit-Limit`, `X-RateLimit-Remaining` y `X-RateLimit-Reset` acompañan cada respuesta.
- `/health` y `/ready` nunca se limitan.
- Los contadores viven en Redis (claves `ratelimit:*`, script atómico), compartidos por todas las
  instancias. Sin Redis, o mientras Redis falla, se cuentan en la memoria de cada instancia: el límite
  sigue aplicando por instancia y una caída de Redis no bloquea la API.
- `refreshToken` no está en la ventana `auth`: lo protegen la rotación y la detección de reuso (PL-14).
  El bloqueo de cuenta por contraseñas fallidas (PL-14) sigue igual; la ventana `auth` frena además el
  probar muchas cuentas desde una misma dirección.
- **Detrás de un proxy** (Coolify/Traefik) hay que definir `TRUST_PROXY` (por ejemplo `1`); si no,
  todos los clientes comparten la IP del proxy y su límite.
- En las pruebas (`NODE_ENV=test`) está apagado salvo `RATE_LIMIT_ENABLED=true`.

## Límites de las consultas GraphQL

Regla de validación de Apollo (`src/security/graphql-limits.ts`): rechaza la operación antes de
ejecutarla, con HTTP 400 y `GRAPHQL_VALIDATION_FAILED`, cuando supera:

| Variable | Por defecto | Qué mide |
| --- | --- | --- |
| `GRAPHQL_MAX_DEPTH` | 10 | Niveles de anidación (un campo raíz es el nivel 1). |
| `GRAPHQL_MAX_FIELDS` | 500 | Campos pedidos, con los fragmentos expandidos. |
| `GRAPHQL_MAX_ALIASES` | 30 | Campos con alias (cada alias repite el trabajo). |

Los campos de introspección (`__schema`, `__type`, `__typename`) no cuentan; la introspección está
apagada en producción. Las peticiones en lote (`[...]`) siguen desactivadas (valor por defecto de Apollo).

## Cabeceras de seguridad (helmet)

`configureHttp` (`src/app.setup.ts`), usado por `main.ts` y por el e2e, aplica `helmet` antes de CORS.
En producción van los valores por defecto de helmet: `X-Content-Type-Options`, `X-Frame-Options`,
`Strict-Transport-Security`, `Content-Security-Policy`, sin `X-Powered-By`. Fuera de producción se
apagan `Content-Security-Policy` y `Cross-Origin-Embedder-Policy` para que Apollo Sandbox
(`GET /graphql`) cargue sus scripts.

## Orden de apagado

Con `SIGTERM`, Nest ejecuta `onModuleDestroy`, luego `beforeApplicationShutdown` (Terminus responde 503
en `/ready` durante 2 s mientras el tráfico se drena), luego cierra el servidor HTTP y por último
`onApplicationShutdown`. PostgreSQL (`PrismaService`) y Redis (`RedisModule`, `RedisPermissionCache`)
se desconectan en `onApplicationShutdown`, así las peticiones en curso durante el drenaje conservan sus
conexiones. Lo que necesita la base al cerrar (envíos push en vuelo, auditoría de reuso de refresh token)
se registra con `PrismaService.beforeDisconnect` y corre justo antes de desconectar.

## Observabilidad: NestJS Observe

- `@nestjs/observe` está instalado y conectado (`src/observe.ts`, `ObserveModule` en `app.module.ts`,
  `instrument` en `main.ts`). Registra peticiones, errores con su contexto de código, consultas a la
  base, tareas programadas y métricas de proceso.
- Solo reporta con `NODE_ENV=production` y `OBSERVE_APP_KEY` + `OBSERVE_APP_SECRET` definidos; sin ellos no
  registra ni envía nada. Las claves se obtienen con `npx @nestjs/observe link` o en la página API Keys del
  panel, y van en los secretos del entorno, nunca en el repositorio. `OBSERVE_SERVICE_ID` (por defecto
  `karsys-api`) nombra el servicio.
- El identificador de traza es el mismo que la API devuelve en `x-request-id`, en
  `extensions.traceId` de los errores y que se guarda en `AuditLog.trace_id`.
- `/health` y `/ready` no se registran. El usuario de cada traza es su `publicId`.
