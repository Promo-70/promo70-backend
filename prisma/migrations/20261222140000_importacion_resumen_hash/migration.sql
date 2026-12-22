-- PL-19: simulation summary and file hash on import batches.
ALTER TABLE "ImportBatch" ADD COLUMN "summary" JSONB;
ALTER TABLE "ImportBatch" ADD COLUMN "file_hash" VARCHAR(64);

CREATE INDEX "ImportBatch_file_hash_idx" ON "ImportBatch"("file_hash");

-- Business parameter (PL-17) read by the import service; existing values are kept.
INSERT INTO "SystemParameter" ("public_id", "param_key", "param_value", "data_type", "description")
VALUES (uuidv7(), 'IMPORT_MAX_ROWS', '5000', 'INT', 'Máximo de filas de datos por archivo de importación (PL-19), de 1 a 50000')
ON CONFLICT ("param_key") DO NOTHING;
