-- GC-01: one official rate per effective date
CREATE UNIQUE INDEX "tasa_fecha_unica" ON "Rate"("from_currency_id", "to_currency_id", "effective_date");

-- ===================================================================
-- Constraints Prisma cannot express (prisma/sql/constraints.sql)
-- ===================================================================
ALTER TABLE "Rate" ADD CONSTRAINT "tasa_positiva" CHECK (rate_value > 0);
ALTER TABLE "Rate" ADD CONSTRAINT "tasa_monedas_distintas" CHECK (from_currency_id <> to_currency_id);
