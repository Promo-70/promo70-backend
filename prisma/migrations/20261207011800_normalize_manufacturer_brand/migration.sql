-- CreateTable
CREATE TABLE "ManufacturerBrand" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManufacturerBrand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManufacturerBrand_public_id_key" ON "ManufacturerBrand"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ManufacturerBrand_name_key" ON "ManufacturerBrand"("name");

-- Backfill distinct manufacturer brands from existing products
INSERT INTO "ManufacturerBrand" ("public_id", "name")
SELECT uuidv7(), b."name"
FROM (
    SELECT DISTINCT ON (lower(trim("manufacturer_brand"))) trim("manufacturer_brand") AS "name"
    FROM "Product"
    WHERE trim("manufacturer_brand") <> ''
    ORDER BY lower(trim("manufacturer_brand")), "id" ASC
) b
ON CONFLICT ("name") DO NOTHING;

-- AlterTable: add nullable column, backfill FK, enforce NOT NULL, drop old text column
ALTER TABLE "Product" ADD COLUMN "manufacturer_brand_id" BIGINT;

UPDATE "Product" p
SET "manufacturer_brand_id" = mb."id"
FROM "ManufacturerBrand" mb
WHERE lower(mb."name") = lower(trim(p."manufacturer_brand"));

ALTER TABLE "Product" ALTER COLUMN "manufacturer_brand_id" SET NOT NULL;
ALTER TABLE "Product" DROP COLUMN "manufacturer_brand";

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_manufacturer_brand_id_fkey" FOREIGN KEY ("manufacturer_brand_id") REFERENCES "ManufacturerBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
