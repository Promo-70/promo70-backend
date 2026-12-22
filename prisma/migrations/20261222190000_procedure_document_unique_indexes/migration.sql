-- Ensure at most one current version per procedure code before creating the partial unique index (TH-02 RT-02)
UPDATE "ProcedureDocument" pd
SET "is_current" = false
WHERE pd."is_current" = true
  AND EXISTS (
    SELECT 1
    FROM "ProcedureDocument" newer
    WHERE newer."code" = pd."code"
      AND newer."is_current" = true
      AND (newer."published_at" > pd."published_at" OR (newer."published_at" = pd."published_at" AND newer."id" > pd."id"))
  );

CREATE UNIQUE INDEX "procedimiento_version_unica" ON "ProcedureDocument"("code", "version");
CREATE UNIQUE INDEX "procedimiento_vigente_unico" ON "ProcedureDocument"("code") WHERE "is_current";
