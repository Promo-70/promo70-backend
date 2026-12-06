-- AlterTable
ALTER TABLE "Partner" ADD COLUMN     "price_list_id" BIGINT;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "price_list_id" BIGINT;

-- AlterTable
ALTER TABLE "SaleLine" ADD COLUMN     "price_list_rule_id" BIGINT;

-- CreateTable
CREATE TABLE "PriceList" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "default_adjustment_pct" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "customer_category" "CustomerCategory",
    "valid_from" TIMESTAMPTZ(6),
    "valid_to" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceListRule" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "price_list_id" BIGINT NOT NULL,
    "product_id" BIGINT,
    "product_category_id" BIGINT,
    "min_qty" DECIMAL(18,3) NOT NULL DEFAULT 1,
    "fixed_price_usd" DECIMAL(18,2),
    "adjustment_pct" DECIMAL(6,2),
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceListRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceList_public_id_key" ON "PriceList"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PriceList_code_key" ON "PriceList"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PriceList_customer_category_key" ON "PriceList"("customer_category");

-- CreateIndex
CREATE UNIQUE INDEX "PriceListRule_public_id_key" ON "PriceListRule"("public_id");

-- CreateIndex
CREATE INDEX "regla_por_producto" ON "PriceListRule"("product_id");

-- CreateIndex
CREATE INDEX "regla_por_categoria" ON "PriceListRule"("product_category_id");

-- AddForeignKey
ALTER TABLE "Partner" ADD CONSTRAINT "Partner_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "PriceList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceList" ADD CONSTRAINT "PriceList_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceListRule" ADD CONSTRAINT "PriceListRule_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceListRule" ADD CONSTRAINT "PriceListRule_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "PriceList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceListRule" ADD CONSTRAINT "PriceListRule_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceListRule" ADD CONSTRAINT "PriceListRule_product_category_id_fkey" FOREIGN KEY ("product_category_id") REFERENCES "ProductCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "PriceList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_price_list_rule_id_fkey" FOREIGN KEY ("price_list_rule_id") REFERENCES "PriceListRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ===================================================================
-- Restricciones que Prisma no expresa (prisma/sql/constraints.sql)
-- ===================================================================
ALTER TABLE "PriceList" ADD CONSTRAINT "lista_vigencia" CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE "PriceList" ADD CONSTRAINT "lista_ajuste_valido" CHECK (default_adjustment_pct > -100);
CREATE UNIQUE INDEX "regla_producto_unica" ON "PriceListRule" ("price_list_id", "product_id", "min_qty") WHERE "product_id" IS NOT NULL;
CREATE UNIQUE INDEX "regla_categoria_unica" ON "PriceListRule" ("price_list_id", "product_category_id", "min_qty") WHERE "product_category_id" IS NOT NULL;
ALTER TABLE "PriceListRule" ADD CONSTRAINT "regla_producto_o_categoria" CHECK ((product_id IS NULL) <> (product_category_id IS NULL));
ALTER TABLE "PriceListRule" ADD CONSTRAINT "regla_precio_o_ajuste" CHECK ((fixed_price_usd IS NULL) <> (adjustment_pct IS NULL));
ALTER TABLE "PriceListRule" ADD CONSTRAINT "regla_min_qty" CHECK (min_qty > 0);
ALTER TABLE "PriceListRule" ADD CONSTRAINT "regla_precio_no_negativo" CHECK (fixed_price_usd IS NULL OR fixed_price_usd >= 0);
ALTER TABLE "PriceListRule" ADD CONSTRAINT "regla_ajuste_valido" CHECK (adjustment_pct IS NULL OR adjustment_pct > -100);
