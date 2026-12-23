-- Unique indexes for versioned procedure documents (TH-02 RT-02).

-- Refuse to run when (code, version) is duplicated: those rows are business documents and must be
-- reviewed by hand, never deleted by a migration.
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(format('%s v%s (%s rows)', code, version, n), ', ')
  INTO duplicates
  FROM (
    SELECT "code", "version", count(*) AS n
    FROM "ProcedureDocument"
    GROUP BY "code", "version"
    HAVING count(*) > 1
  ) d;
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'ProcedureDocument has duplicated (code, version): %. Resolve them by hand before applying this migration.', duplicates;
  END IF;
END $$;

-- Keep only the newest current version per code before creating the partial unique index.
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

-- Chunks of retired versions must not be retrievable by the assistant.
UPDATE "KnowledgeChunk" kc
SET "is_active" = false
FROM "ProcedureDocument" pd
WHERE kc."procedure_document_id" = pd."id"
  AND pd."is_current" = false
  AND kc."is_active" = true;

CREATE UNIQUE INDEX "procedimiento_version_unica" ON "ProcedureDocument"("code", "version");
CREATE UNIQUE INDEX "procedimiento_vigente_unico" ON "ProcedureDocument"("code") WHERE "is_current";
