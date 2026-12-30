-- v2.8: impuesto en la venta. El precio es sin impuesto y el impuesto activo del producto se suma
-- encima; cada línea congela el impuesto, su porcentaje y el monto en USD y VES. Las ventas existentes
-- quedan con impuesto 0 (total = subtotal), como se calcularon.
ALTER TABLE "SaleLine"
    ADD COLUMN "tax_id" BIGINT,
    ADD COLUMN "tax_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN "tax_amount_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "tax_amount_ves" DECIMAL(18,2) NOT NULL DEFAULT 0;

ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "Tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SaleLine" ADD CONSTRAINT "linea_impuesto_no_negativo" CHECK (tax_pct >= 0);

ALTER TABLE "Sale" ADD COLUMN "tax_total_ves" DECIMAL(18,2) NOT NULL DEFAULT 0;
