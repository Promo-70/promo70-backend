# Avisos por Firebase Cloud Messaging y bandeja de notificaciones (PL-18)

Módulo global `src/notifications/`. Retira el CRUD genérico de `UserDevice` y `NotificationLog` (`MODULE_OWNED` y `OWN_PERMISSIONS` en `scripts/dbml/to-graphql.mjs`). Las listas inversas `User.userDevices` y `User.notificationLogs` no existen en GraphQL (`HIDDEN_BACK_RELATIONS`): expondrían tokens FCM y avisos de otros usuarios. Cada usuario ve solo lo suyo con `myNotifications`.

## Servicio interno (`NotificationService`)

- `notify({ permission?, userIds?, type, referenceEntity?, referenceId?, title?, body?, meta? }, tx?)`:
  - Resuelve destinatarios por permiso RBAC (`RbacService.findUserIdsByPermission`, expandiendo comodines como `*` y `<módulo>.*`) y/o lista explícita `userIds` filtrada solo a personal activo con al menos un rol (RF-05; nunca a clientes). `permission` acepta una lista: el destinatario debe tener **todos** los códigos (por ejemplo `purchasing.order.approve` y `purchasing.order.approve.unlimited` para una orden sobre el límite).
  - Construye título, cuerpo (en español) y `dataPayload` mediante `src/notifications/notifications.rules.ts`.
  - `referenceId` debe ser un UUID (columna `uuid`) y `referenceEntity` caber en 50 caracteres: si no, se descartan con una advertencia en el log y el aviso se guarda sin referencia (un valor inválido no hace fallar la operación de negocio).
  - Inserta un `NotificationLog` por destinatario **dentro de la transacción `tx`**, de modo que un rollback o un reintento de la transacción no deja avisos huérfanos ni duplicados. La inserción va dentro de un `SAVEPOINT`: si falla, se deshace solo el aviso, la transacción del llamador sigue usable y el error sube a quien llamó (los notificadores de compras e inventario lo registran en el log sin hacer fallar la operación).
  - Programa el envío por FCM mediante `TransactionService.afterCommit(tx, ...)` (fuera de la solicitud HTTP): los callbacks de un intento revertido o reintentado se descartan. Sin `tx`, el envío se programa de inmediato.
  - Envía a 5 destinatarios en paralelo como máximo, con reintentos exponenciales cortos (`NOTIFICATIONS_SEND_RETRIES`, por defecto `3`) y medición de latencia desde el commit. Al apagar la app espera hasta 10 s los envíos en curso **antes de que Prisma se desconecte** (`PrismaService.beforeDisconnect`, que corre dentro de su `onModuleDestroy`), porque un envío todavía lee tokens y desactiva los inválidos. Nest llama todos los `onModuleDestroy` antes de cualquier `onApplicationShutdown` y no fija el orden entre módulos globales, por eso la espera no puede ir en `onApplicationShutdown`. Lo que no salga en ese tiempo sigue en la bandeja.
  - Clasificación de errores de FCM (`classifyFcmError`, códigos `messaging/*` de firebase-admin):
    - `registration-token-not-registered`, `invalid-registration-token`, `installation-id-not-registered` e `invalid-argument` cuyo mensaje habla del token: desactivan el dispositivo (`UserDevice.isActive = false`) sin tocar el `NotificationLog`.
    - `third-party-auth-error`, `mismatched-credential`, `authentication-error` (credenciales de Firebase o APNs): no se reintentan y se registran como error para que operaciones las corrija; el dispositivo sigue activo.
    - Excepción: firebase-admin también traduce a `mismatched-credential` el `SENDER_ID_MISMATCH` de FCM (el token se emitió para otro proyecto de Firebase); el gateway lo distingue por el detalle `FcmError.errorCode` de la respuesta. No se reintenta. Si FCM ya aceptó algún mensaje desde que arrancó la app (las credenciales funcionan), el token es el culpable y el dispositivo se desactiva. Si no, puede ser una cuenta de servicio equivocada (todos los tokens darían el mismo error): el dispositivo se conserva y el error se registra una sola vez por token.
    - Mensaje rechazado (`invalid-argument` sin relación con el token, `invalid-payload`, `payload-size-limit-exceeded`, etc.): no se reintenta.
    - El resto (red, 5xx, cuotas): se reintenta.
  - Si FCM aceptó parte de los tokens, solo se reenvía a los que pidió reintentar, aunque falle la desactivación de los inválidos.

## Tipos de aviso

- `STOCK_ALERT`: existencia bajo el mínimo.
- `APPROVAL_PENDING`: orden de compra, ajuste de inventario o diferencia de caja esperando aprobación.
- `APPROVAL_DECISION`: aprobación o rechazo comunicado a quien originó la solicitud (por ejemplo `PurchaseNotifier.decided`).

## Quién recibe cada aviso

- Orden de compra pendiente (`PurchaseNotifier.approvalPending`): quienes tienen `purchasing.order.approve`; si el total supera `PURCHASE_APPROVAL_LIMIT_USD`, solo quienes además tienen `purchasing.order.approve.unlimited` (los únicos que pueden aprobarla). Si el límite no se puede leer, solo estos últimos.
- Conteo de inventario con diferencias (`CountNotifier.pendingApproval`): `inventory.adjustment.approve`. El aviso se escribe en la transacción del conteo (también en la sincronización offline) y el push sale después del commit.

## Hora de envío (`sent_at`)

`NotificationLog.sent_at` es la hora en que el aviso entra a la bandeja, junto con la operación que lo origina (RT-08). El push FCM sale después del commit; su latencia y resultado (aceptado, token inválido, reintentos agotados) quedan en los logs de `NotificationService`. Un aviso cuyo push falla sigue en la bandeja con su `sent_at`.

## Operaciones GraphQL (solo personal autenticado con rol activo)

Un usuario sin rol (cliente) recibe `FORBIDDEN` (RT-06). Los roles se leen del usuario autenticado, ya cargado en cada solicitud, sin consulta extra.

- `Mutation.registerDevice(input: RegisterDeviceInput!): UserDevice`: upsert por `fcmToken` (único), reasignándolo al usuario actual y activándolo. En la misma transacción desactiva los otros tokens activos del mismo `deviceId` (rotación del token o un usuario distinto que inicia sesión en el mismo teléfono), así un teléfono recibe un solo push y solo para quien tiene la sesión. Las altas sobre un mismo `deviceId` se serializan con `pg_advisory_xact_lock`, para que dos registros simultáneos no queden ambos activos.
  - `deviceId` lo envía el cliente y no es secreto: solo decide cuál fila es la actual de ese teléfono. Quien conozca el `deviceId` de otro teléfono y tenga un rol puede desactivar los tokens de ese teléfono al registrar el suyo; el teléfono afectado vuelve a recibir avisos en cuanto llame de nuevo a `registerDevice` (la app debe hacerlo al iniciar sesión y al rotar el token). No expone avisos ni tokens ajenos.
- `Mutation.unregisterDevice(deviceId: String!): Boolean`: desactiva el dispositivo del usuario.
- `Query.myNotifications(unreadOnly, skip, take): [NotificationLog!]!`: bandeja paginada con `page()`.
- `Query.unreadNotificationsCount: Int!`: contador de avisos sin leer.
- `Mutation.markNotificationRead(id: String!): NotificationLog`: marca un aviso propio como leído (`NOT_FOUND` para avisos ajenos).
- `Mutation.markAllNotificationsRead: Int!`: marca todos los avisos propios como leídos.

## Configuración

- `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON en base64 o plano) o `FIREBASE_SERVICE_ACCOUNT_PATH`: obligatoria cuando `NODE_ENV=production`. En desarrollo sin credenciales usa `LogPushGateway`. Al arrancar se valida que sea JSON (o base64 de JSON) con `project_id`, `client_email` y `private_key`; el mensaje de error nombra la variable y nunca repite su contenido.
- `NOTIFICATIONS_SEND_RETRIES`: intentos de reenvío ante fallos transitorios de FCM (por defecto `3`).

## Índices

`notification_log_inbox_idx` en `NotificationLog (user_id, is_read, sent_at)`:

- `unreadNotificationsCount` y `myNotifications(unreadOnly: true)` fijan `user_id` e `is_read`, así que PostgreSQL recorre el índice hacia atrás para `ORDER BY sent_at DESC` sin ordenar.
- `myNotifications` sin `unreadOnly` (la bandeja completa, `ORDER BY sent_at DESC, id DESC`) usa el índice para filtrar por `user_id`, pero ordena las filas de ese usuario. Con los volúmenes esperados por usuario es barato; si se vuelve lento, agregar un segundo índice en `(user_id, sent_at)`.
