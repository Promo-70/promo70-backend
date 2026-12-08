-- Transmission as an enum, drive type (traction) on the vehicle, and a Manufacturer table for products.
-- Existing data is converted in place: no rows are lost.

-- CreateEnum
CREATE TYPE "TransmissionType" AS ENUM ('AUTOMATIC', 'MANUAL', 'DUAL');

-- CreateEnum
CREATE TYPE "DriveType" AS ENUM ('FOUR_BY_TWO', 'FOUR_BY_FOUR', 'AWD');

-- Car.transmission: free text -> TransmissionType
DROP INDEX "car_unico";

ALTER TABLE "Car" ALTER COLUMN "transmission" TYPE "TransmissionType" USING (
  CASE
    WHEN "transmission" IS NULL OR btrim("transmission") = '' THEN NULL
    WHEN lower("transmission") LIKE 'autom%' THEN 'AUTOMATIC'
    WHEN lower("transmission") LIKE 'sincr%' OR lower("transmission") LIKE 'manual%' OR lower("transmission") LIKE 'mec%' THEN 'MANUAL'
    WHEN lower("transmission") LIKE 'dual%' THEN 'DUAL'
    ELSE NULL
  END
)::"TransmissionType";

-- AddColumn
ALTER TABLE "Car" ADD COLUMN "drive_type" "DriveType";

-- CreateIndex
CREATE UNIQUE INDEX "car_unico" ON "Car"("car_model_id", "year_from", "engine_id", "transmission", "drive_type", "version_trim") NULLS NOT DISTINCT;

-- CreateTable
CREATE TABLE "Manufacturer" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Manufacturer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Manufacturer_public_id_key" ON "Manufacturer"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Manufacturer_name_key" ON "Manufacturer"("name");

-- One manufacturer per distinct brand text already on products (first spelling wins, case-insensitive).
-- public_id is UUIDv7, as Prisma's uuid(7) default writes it.
INSERT INTO "Manufacturer" ("public_id", "name")
SELECT uuidv7(), name
FROM (
  SELECT DISTINCT ON (lower(btrim("manufacturer_brand"))) btrim("manufacturer_brand") AS name
  FROM "Product"
  ORDER BY lower(btrim("manufacturer_brand")), "id"
) brands;

-- Product.manufacturer_brand (text) -> Product.manufacturer_id (FK)
ALTER TABLE "Product" ADD COLUMN "manufacturer_id" BIGINT;

UPDATE "Product" p
SET "manufacturer_id" = m."id"
FROM "Manufacturer" m
WHERE lower(m."name") = lower(btrim(p."manufacturer_brand"));

ALTER TABLE "Product" ALTER COLUMN "manufacturer_id" SET NOT NULL;

ALTER TABLE "Product" DROP COLUMN "manufacturer_brand";

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_manufacturer_id_fkey" FOREIGN KEY ("manufacturer_id") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===================================================================
-- Constraints Prisma cannot express (prisma/sql/constraints.sql)
-- ===================================================================
CREATE UNIQUE INDEX "fabricante_nombre_unico" ON "Manufacturer" (lower(name));
