-- PL-18: bandeja (myNotifications) y contador de no leídos por usuario.
CREATE INDEX IF NOT EXISTS "notification_log_inbox_idx" ON "NotificationLog"("user_id", "is_read", "sent_at");
