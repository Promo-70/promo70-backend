-- Indexes for fast AuditLog queries by date range, user, document, and action (PL-03 RT-05)
CREATE INDEX "audit_log_created_at_idx" ON "AuditLog"("created_at");
CREATE INDEX "audit_log_user_created_at_idx" ON "AuditLog"("user_id", "created_at");
CREATE INDEX "audit_log_entity_idx" ON "AuditLog"("entity_name", "entity_public_id");
CREATE INDEX "audit_log_action_created_at_idx" ON "AuditLog"("action", "created_at");

-- A user with audit rows cannot be deleted: ON DELETE SET NULL would UPDATE AuditLog, which the
-- append-only triggers below reject. Deactivate the user instead (RNF-02).
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_user_id_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce append-only immutability on AuditLog at the PostgreSQL level (PL-03 RT-04, RNF-02)
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only: % is not allowed (RNF-02)', TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_no_update ON "AuditLog";
CREATE TRIGGER trg_audit_log_no_update
  BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

DROP TRIGGER IF EXISTS trg_audit_log_no_delete ON "AuditLog";
CREATE TRIGGER trg_audit_log_no_delete
  BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

DROP TRIGGER IF EXISTS trg_audit_log_no_truncate ON "AuditLog";
CREATE TRIGGER trg_audit_log_no_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();
