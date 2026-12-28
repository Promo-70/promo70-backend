-- v2.7: categorías de cliente para las que se permite cada lista de precios (lista por defecto de la
-- venta y cambio manual con sales.priceList.override). La lista por defecto de una categoría
-- (PriceList.customer_category) ya se considera permitida para ella y no necesita fila aquí.
CREATE TABLE "PriceListCustomerCategory" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "price_list_id" BIGINT NOT NULL,
    "customer_category" "CustomerCategory" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceListCustomerCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PriceListCustomerCategory_public_id_key" ON "PriceListCustomerCategory"("public_id");
CREATE UNIQUE INDEX "lista_categoria_unica" ON "PriceListCustomerCategory"("price_list_id", "customer_category");
CREATE INDEX "lista_por_categoria_cliente" ON "PriceListCustomerCategory"("customer_category");

ALTER TABLE "PriceListCustomerCategory" ADD CONSTRAINT "PriceListCustomerCategory_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "PriceList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
