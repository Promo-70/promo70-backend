# Avisos por Firebase Cloud Messaging y bandeja de notificaciones (PL-18)

Módulo global `src/notifications/`. Retira el CRUD genérico de `UserDevice` y `NotificationLog` (`MODULE_OWNED`, `OWN_PERMISSIONS` y `OWN_READ_PERMISSION: 'rbac.manage'` en `scripts/dbml/to-graphql.mjs`).

## Servicio interno (`NotificationService`)

- `notify({ permission?, userIds?, type, referenceEntity?, referenceId?, title?, body?, meta? }, tx?)`:
  - Resuelve destinatarios por permiso RBAC (`RbacService.findUserIdsByPermission`, expandiendo comodines como `*` y `<módulo>.*`) y/o lista explícita `userIds` filtrada solo a personal activo con al menos un rol (RF-05; nunca a clientes).
  - Construye título, cuerpo (en español) y `dataPayload` mediante `src/notifications/notifications.rules.ts`.
  - Inserta un `NotificationLog` por destinatario **dentro de la transacción `tx`**, de modo que un rollback no deja avisos huérfanos.
  - Programa el envío por FCM mediante `TransactionService.afterCommit(tx, ...)` (fuera de la solicitud HTTP), con reintentos exponenciales cortos (`NOTIFICATIONS_SEND_RETRIES`, por defecto `3`) y medición de latencia desde el commit.
  - Desactiva automáticamente los dispositivos cuyo token FCM devuelva `registration-token-not-registered` o `invalid-registration-token` (`UserDevice.isActive = false`) sin alterar el registro en la bandeja (`NotificationLog`).

## Operaciones GraphQL (solo personal autenticado con rol activo)

- `Mutation.registerDevice(input: RegisterDeviceInput!): UserDevice`: upsert por `fcmToken` (único), reasignándolo al usuario actual y activándolo.
- `Mutation.unregisterDevice(deviceId: String!): Boolean`: desactiva el dispositivo del usuario.
- `Query.myNotifications(unreadOnly, skip, take): [NotificationLog!]!`: bandeja paginada con `page()`.
- `Query.unreadNotificationsCount: Int!`: contador de avisos sin leer.
- `Mutation.markNotificationRead(id: String!): NotificationLog`: marca un aviso propio como leído (`NOT_FOUND` para avisos ajenos).
- `Mutation.markAllNotificationsRead: Int!`: marca todos los avisos propios como leídos.

## Configuración

- `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON en base64 o plano) o `FIREBASE_SERVICE_ACCOUNT_PATH`: obligatoria cuando `NODE_ENV=production`. En desarrollo sin credenciales usa `LogPushGateway`.
- `NOTIFICATIONS_SEND_RETRIES`: intentos de reenvío ante fallos transitorios de FCM (por defecto `3`).
