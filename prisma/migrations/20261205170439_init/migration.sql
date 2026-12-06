-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "ProductFitmentType" AS ENUM ('SPECIFIC', 'UNIVERSAL');

-- CreateEnum
CREATE TYPE "EngineFuelType" AS ENUM ('GASOLINE', 'DIESEL', 'GAS', 'HYBRID', 'ELECTRIC');

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'BOTH');

-- CreateEnum
CREATE TYPE "CustomerCategory" AS ENUM ('PARTICULAR', 'WORKSHOP_MECHANIC', 'FLEET');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('QUOTATION', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryType" AS ENUM ('PICKUP', 'DELIVERY');

-- CreateEnum
CREATE TYPE "FulfillmentStatus" AS ENUM ('RECEIVED', 'SENT', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockLocationType" AS ENUM ('INTERNAL', 'SUPPLIER', 'CUSTOMER', 'CUSTODY', 'DAMAGED', 'INVENTORY_LOSS');

-- CreateEnum
CREATE TYPE "ItemCondition" AS ENUM ('AVAILABLE', 'DAMAGED', 'IN_CUSTODY');

-- CreateEnum
CREATE TYPE "PickingType" AS ENUM ('INCOMING_PURCHASE', 'INCOMING_RETURN', 'OUTGOING_SALE', 'INTERNAL_TRANSFER', 'INVENTORY_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PickingStatus" AS ENUM ('DRAFT', 'PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InventoryCountStatus" AS ENUM ('IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InvoiceType" AS ENUM ('FC', 'NC', 'ND');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('REPORTED', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WarrantyStatus" AS ENUM ('UNDER_REVIEW', 'IN_CUSTODY', 'APPROVED', 'REJECTED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "SyncOperationStatus" AS ENUM ('PENDING', 'APPLIED', 'CONFLICT_DETECTED', 'RESOLVED_MANUALLY', 'DISCARDED');

-- CreateEnum
CREATE TYPE "POSSessionStatus" AS ENUM ('OPEN', 'CLOSING_CONTROL', 'CLOSED_MATCHED', 'CLOSED_WITH_DIFFERENCE');

-- CreateEnum
CREATE TYPE "UnitMeasureType" AS ENUM ('UP', 'DOWN', 'BASE');

-- CreateEnum
CREATE TYPE "SalesChannel" AS ENUM ('COUNTER', 'WEB', 'MOBILE');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'RELEASED', 'CONSUMED');

-- CreateEnum
CREATE TYPE "UserTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('ANDROID', 'IOS', 'WEB');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('STOCK_ALERT', 'APPROVAL_PENDING');

-- CreateEnum
CREATE TYPE "AssistantQueryStatus" AS ENUM ('ANSWER', 'CLARIFY', 'ABSTAIN');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('VALIDATING', 'REJECTED', 'READY', 'APPROVED', 'IMPORTED');

-- CreateTable
CREATE TABLE "User" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "partner_id" BIGINT,
    "username" VARCHAR(100) NOT NULL,
    "email" VARCHAR(150) NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSecurity" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "last_login_at" TIMESTAMPTZ(6),
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "password_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "email_verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSecurity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserToken" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "token_type" "UserTokenType" NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "module" VARCHAR(50) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "role_id" BIGINT NOT NULL,
    "permission_id" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRole" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "role_id" BIGINT NOT NULL,
    "assigned_by" BIGINT,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemParameter" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "param_key" VARCHAR(100) NOT NULL,
    "param_value" TEXT NOT NULL,
    "data_type" VARCHAR(30) NOT NULL,
    "description" TEXT,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemParameter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT,
    "action" VARCHAR(50) NOT NULL,
    "entity_name" VARCHAR(80) NOT NULL,
    "entity_public_id" UUID NOT NULL,
    "old_values" JSONB,
    "new_values" JSONB,
    "reason" TEXT,
    "trace_id" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "import_type" VARCHAR(50) NOT NULL,
    "file_url" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'VALIDATING',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "error_report" JSONB,
    "uploaded_by" BIGINT NOT NULL,
    "approved_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "imported_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDevice" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "fcm_token" TEXT NOT NULL,
    "device_id" VARCHAR(100) NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "app_version" VARCHAR(30),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "notification_type" "NotificationType" NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "body" TEXT NOT NULL,
    "reference_entity" VARCHAR(50),
    "reference_id" UUID,
    "data_payload" JSONB,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(6),

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncQueueLog" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "device_id" VARCHAR(100) NOT NULL,
    "operation_type" VARCHAR(50) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "SyncOperationStatus" NOT NULL DEFAULT 'PENDING',
    "conflict_reason" TEXT,
    "reviewed_by" BIGINT,
    "created_offline_at" TIMESTAMPTZ(6) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncQueueLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Currency" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" CHAR(3) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "symbol" VARCHAR(10) NOT NULL,
    "is_base" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Currency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rate" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "from_currency_id" BIGINT NOT NULL,
    "to_currency_id" BIGINT NOT NULL,
    "rate_value" DECIMAL(18,6) NOT NULL,
    "effective_date" TIMESTAMPTZ(6) NOT NULL,
    "registered_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTerm" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTermLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "term_id" BIGINT NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "days_due" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentTermLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "currency_id" BIGINT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "requires_reference" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tax" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "percentage" DECIMAL(5,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tax_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Partner" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "tax_id" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "partner_type" "PartnerType" NOT NULL,
    "customer_category" "CustomerCategory" DEFAULT 'PARTICULAR',
    "email" VARCHAR(150),
    "phone" VARCHAR(50),
    "address" TEXT,
    "credit_limit_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "current_balance_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "payment_term_id" BIGINT,
    "supplier_lead_time_days" INTEGER,
    "supplier_conditions" TEXT,
    "accepts_marketing_contact" BOOLEAN NOT NULL DEFAULT false,
    "marketing_consent_updated_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarBrand" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CarBrand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarModel" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "car_brand_id" BIGINT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CarModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Engine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "manufacturer" VARCHAR(100),
    "displacement_l" DECIMAL(4,1) NOT NULL,
    "cylinders" SMALLINT,
    "valve_train" VARCHAR(20),
    "fuel_type" "EngineFuelType" NOT NULL DEFAULT 'GASOLINE',
    "aspiration" VARCHAR(30),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Engine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Car" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "car_model_id" BIGINT NOT NULL,
    "year_from" INTEGER NOT NULL,
    "year_to" INTEGER,
    "engine_id" BIGINT NOT NULL,
    "transmission" VARCHAR(50),
    "version_trim" VARCHAR(100),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Car_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientCar" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "partner_id" BIGINT NOT NULL,
    "car_id" BIGINT NOT NULL,
    "license_plate" VARCHAR(20),
    "vin" VARCHAR(50),
    "alias" VARCHAR(100),
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientCar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryUnitMeasure" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryUnitMeasure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnitMeasure" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "category_id" BIGINT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "allow_decimals" BOOLEAN NOT NULL DEFAULT false,
    "type" "UnitMeasureType" NOT NULL,
    "equivalent" DECIMAL(16,4),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnitMeasure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCategory" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "parent_id" BIGINT,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "warranty_coverage_days" INTEGER NOT NULL DEFAULT 30,
    "determinant_variable_name" VARCHAR(150),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "category_id" BIGINT NOT NULL,
    "unit_measure_id" BIGINT NOT NULL,
    "tax_id" BIGINT,
    "oem_code" VARCHAR(100) NOT NULL,
    "internal_sku" VARCHAR(100) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "manufacturer_brand" VARCHAR(100) NOT NULL,
    "fitment_type" "ProductFitmentType" NOT NULL DEFAULT 'SPECIFIC',
    "technical_specs" JSONB,
    "embedding" vector(768),
    "price_usd" DECIMAL(18,2) NOT NULL,
    "cost_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "qty_available" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qty_reserved" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qty_in_custody" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qty_damaged" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnicalSource" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "source_type" VARCHAR(50) NOT NULL,
    "version" VARCHAR(50) NOT NULL,
    "file_url" TEXT,
    "replaces_source_id" BIGINT,
    "control_queries_passed" BOOLEAN NOT NULL DEFAULT false,
    "published_by" BIGINT,
    "published_at" TIMESTAMPTZ(6),
    "retired_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TechnicalSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAlternateCode" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "alternate_code" VARCHAR(100) NOT NULL,
    "brand_reference" VARCHAR(100),
    "technical_source_id" BIGINT NOT NULL,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAlternateCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductEquivalence" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "equivalent_product_id" BIGINT NOT NULL,
    "technical_source_id" BIGINT NOT NULL,
    "notes" TEXT,
    "is_bidirectional" BOOLEAN NOT NULL DEFAULT true,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductEquivalence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCompatibility" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "car_id" BIGINT,
    "engine_id" BIGINT,
    "technical_source_id" BIGINT NOT NULL,
    "determinant_variable_value" VARCHAR(150),
    "notes" TEXT,
    "verified_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductCompatibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeChunk" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "technical_source_id" BIGINT,
    "procedure_document_id" BIGINT,
    "page" INTEGER,
    "section" VARCHAR(250),
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "content_tsv" tsvector,
    "embedding" vector(768) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlQuery" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "technical_source_id" BIGINT NOT NULL,
    "question" TEXT NOT NULL,
    "expected_product_id" BIGINT,
    "expected_reference" VARCHAR(250),
    "category_id" BIGINT,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlQueryRun" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "control_query_id" BIGINT NOT NULL,
    "technical_source_id" BIGINT NOT NULL,
    "run_batch_id" UUID NOT NULL,
    "embedding_model" VARCHAR(100) NOT NULL,
    "hit_rank" INTEGER,
    "passed" BOOLEAN NOT NULL,
    "executed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlQueryRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantQuery" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT,
    "channel" "SalesChannel" NOT NULL,
    "input_type" VARCHAR(10) NOT NULL,
    "input_text" TEXT,
    "interpretation" JSONB,
    "status" "AssistantQueryStatus" NOT NULL,
    "candidates" JSONB,
    "chosen_product_id" BIGINT,
    "trace_id" VARCHAR(64) NOT NULL,
    "response_ms" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLocation" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "parent_id" BIGINT,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "location_type" "StockLocationType" NOT NULL,
    "is_sellable" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lot" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "lot_number" VARCHAR(100) NOT NULL,
    "expiration_date" DATE,
    "qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockQuant" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "location_id" BIGINT NOT NULL,
    "lot_id" BIGINT,
    "condition" "ItemCondition" NOT NULL DEFAULT 'AVAILABLE',
    "qty_on_hand" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qty_reserved" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockQuant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReservation" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "sale_id" BIGINT NOT NULL,
    "sale_line_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "location_id" BIGINT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "release_reason" VARCHAR(50),
    "consumed_move_id" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepositionRule" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "preferred_supplier_id" BIGINT,
    "min_qty" DECIMAL(18,3) NOT NULL,
    "max_qty" DECIMAL(18,3) NOT NULL,
    "rotation_index" DECIMAL(10,4) DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepositionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReasonStockMove" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReasonStockMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockPicking" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "picking_number" VARCHAR(50) NOT NULL,
    "picking_type" "PickingType" NOT NULL,
    "status" "PickingStatus" NOT NULL DEFAULT 'DRAFT',
    "source_location_id" BIGINT NOT NULL,
    "dest_location_id" BIGINT NOT NULL,
    "purchase_id" BIGINT,
    "sale_id" BIGINT,
    "warranty_claim_id" BIGINT,
    "inventory_count_id" BIGINT,
    "reason_id" BIGINT NOT NULL,
    "created_by" BIGINT NOT NULL,
    "approved_by" BIGINT,
    "approval_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockPicking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMove" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "picking_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "source_location_id" BIGINT NOT NULL,
    "dest_location_id" BIGINT NOT NULL,
    "expected_qty" DECIMAL(18,3) NOT NULL,
    "done_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_cost_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "purchase_line_id" BIGINT,
    "sale_line_id" BIGINT,
    "reverses_move_id" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMoveLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "stock_move_id" BIGINT NOT NULL,
    "lot_id" BIGINT,
    "source_location_id" BIGINT NOT NULL,
    "dest_location_id" BIGINT NOT NULL,
    "condition" "ItemCondition" NOT NULL DEFAULT 'AVAILABLE',
    "qty" DECIMAL(18,3) NOT NULL,
    "scanned_by_camera" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMoveLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockInventoryCount" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "location_id" BIGINT NOT NULL,
    "status" "InventoryCountStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "counted_by" BIGINT NOT NULL,
    "reviewed_by" BIGINT,
    "investigation_cause" TEXT,
    "counted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockInventoryCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockInventoryCountLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "inventory_count_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "lot_id" BIGINT,
    "system_qty" DECIMAL(18,3) NOT NULL,
    "counted_qty" DECIMAL(18,3) NOT NULL,
    "difference_qty" DECIMAL(18,3) NOT NULL,
    "reason_id" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockInventoryCountLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLayer" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "product_id" BIGINT NOT NULL,
    "stock_move_id" BIGINT NOT NULL,
    "initial_qty" DECIMAL(18,3) NOT NULL,
    "remaining_qty" DECIMAL(18,3) NOT NULL,
    "unit_cost_usd" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockLayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "order_number" VARCHAR(50) NOT NULL,
    "supplier_id" BIGINT NOT NULL,
    "currency_id" BIGINT NOT NULL,
    "rate_id" BIGINT,
    "exchange_rate_value" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "justification" TEXT,
    "subtotal_usd" DECIMAL(18,2) NOT NULL,
    "tax_total_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_usd" DECIMAL(18,2) NOT NULL,
    "created_by" BIGINT NOT NULL,
    "reviewed_by" BIGINT,
    "review_reason" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "purchase_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "ordered_qty" DECIMAL(18,3) NOT NULL,
    "received_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_cost_usd" DECIMAL(18,2) NOT NULL,
    "subtotal_with_tax_usd" DECIMAL(18,2) NOT NULL,
    "subtotal_usd" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Promotion" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromotionLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "promotion_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "promotional_price_usd" DECIMAL(18,2) NOT NULL,
    "discount_percentage" DECIMAL(5,2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromotionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sale" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "order_number" VARCHAR(50) NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "seller_id" BIGINT,
    "pos_session_id" BIGINT,
    "channel" "SalesChannel" NOT NULL,
    "status" "SaleStatus" NOT NULL DEFAULT 'QUOTATION',
    "is_credit_sale" BOOLEAN NOT NULL DEFAULT false,
    "payment_term_id" BIGINT,
    "currency_id" BIGINT NOT NULL,
    "rate_id" BIGINT NOT NULL,
    "exchange_rate_ves" DECIMAL(18,6) NOT NULL,
    "subtotal_usd" DECIMAL(18,2) NOT NULL,
    "discount_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_usd" DECIMAL(18,2) NOT NULL,
    "total_ves" DECIMAL(18,2) NOT NULL,
    "balance_due_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "valid_until" TIMESTAMPTZ(6),
    "credit_override_by" BIGINT,
    "credit_override_reason" TEXT,
    "cancelled_by" BIGINT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "delivery_type" "DeliveryType" NOT NULL DEFAULT 'PICKUP',
    "fulfillment_status" "FulfillmentStatus" NOT NULL DEFAULT 'RECEIVED',
    "delivery_address" TEXT,
    "authorized_receiver" VARCHAR(150),
    "sent_at" TIMESTAMPTZ(6),
    "sent_by" BIGINT,
    "delivered_at" TIMESTAMPTZ(6),
    "delivered_by" BIGINT,
    "due_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "sale_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "promotion_line_id" BIGINT,
    "qty" DECIMAL(18,3) NOT NULL,
    "unit_price_usd" DECIMAL(18,2) NOT NULL,
    "unit_price_ves" DECIMAL(18,2) NOT NULL,
    "subtotal_usd" DECIMAL(18,2) NOT NULL,
    "subtotal_ves" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "type" "InvoiceType" NOT NULL,
    "document_number" VARCHAR(50) NOT NULL,
    "parent_id" BIGINT,
    "sale_id" BIGINT,
    "purchase_id" BIGINT,
    "warranty_claim_id" BIGINT,
    "partner_id" BIGINT NOT NULL,
    "issue_date" DATE NOT NULL,
    "rate_id" BIGINT NOT NULL,
    "rate" DECIMAL(18,6) NOT NULL,
    "total_usd" DECIMAL(18,2) NOT NULL,
    "total_ves" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "invoice_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "tax_id" BIGINT,
    "qty" DECIMAL(18,3) NOT NULL,
    "unit_price_usd" DECIMAL(18,2) NOT NULL,
    "subtotal_usd" DECIMAL(18,2) NOT NULL,
    "tax_amount_usd" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_usd" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "partner_id" BIGINT NOT NULL,
    "payment_method_id" BIGINT NOT NULL,
    "pos_session_id" BIGINT,
    "currency_id" BIGINT NOT NULL,
    "rate_id" BIGINT NOT NULL,
    "exchange_rate_ves" DECIMAL(18,6) NOT NULL,
    "amount_original" DECIMAL(18,2) NOT NULL,
    "amount_usd_equivalent" DECIMAL(18,2) NOT NULL,
    "reference_number" VARCHAR(100),
    "description" TEXT,
    "receipt_image_url" TEXT,
    "ai_extraction" JSONB,
    "status" "PaymentStatus" NOT NULL DEFAULT 'REPORTED',
    "payment_date" TIMESTAMPTZ(6) NOT NULL,
    "reported_by" BIGINT,
    "verified_by" BIGINT,
    "rejection_reason" TEXT,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentPartial" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "payment_id" BIGINT NOT NULL,
    "sale_id" BIGINT NOT NULL,
    "invoice_id" BIGINT,
    "amount_applied_usd" DECIMAL(18,2) NOT NULL,
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentPartial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "POS" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "POS_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "POSSession" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "pos_id" BIGINT NOT NULL,
    "cashier_id" BIGINT NOT NULL,
    "status" "POSSessionStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),
    "difference_authorized_by" BIGINT,
    "difference_authorization_reason" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "POSSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "POSSessionLine" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "pos_session_id" BIGINT NOT NULL,
    "payment_method_id" BIGINT NOT NULL,
    "currency_id" BIGINT NOT NULL,
    "expected_amount" DECIMAL(18,2) NOT NULL,
    "counted_amount" DECIMAL(18,2) NOT NULL,
    "difference_amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "POSSessionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WarrantyClaim" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "claim_number" VARCHAR(50) NOT NULL,
    "sale_id" BIGINT NOT NULL,
    "sale_line_id" BIGINT NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "claimed_qty" DECIMAL(18,3) NOT NULL,
    "status" "WarrantyStatus" NOT NULL DEFAULT 'UNDER_REVIEW',
    "customer_declared_reason" TEXT NOT NULL,
    "evidence_urls" JSONB,
    "verified_technical_cause" TEXT,
    "resolution_type" VARCHAR(50),
    "resolution_notes" TEXT,
    "evaluated_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarrantyClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcedureDocument" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "doc_type" VARCHAR(50) NOT NULL,
    "content_markdown" TEXT NOT NULL,
    "version" VARCHAR(30) NOT NULL,
    "replaces_document_id" BIGINT,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "published_by" BIGINT NOT NULL,
    "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcedureDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcedureRoleAccess" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "procedure_document_id" BIGINT NOT NULL,
    "role_id" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcedureRoleAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupervisedPractice" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "trainee_user_id" BIGINT NOT NULL,
    "supervisor_user_id" BIGINT NOT NULL,
    "procedure_document_id" BIGINT NOT NULL,
    "result" VARCHAR(50) NOT NULL,
    "observations" TEXT,
    "practiced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupervisedPractice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_public_id_key" ON "User"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "UserSecurity_public_id_key" ON "UserSecurity"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserSecurity_user_id_key" ON "UserSecurity"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserToken_public_id_key" ON "UserToken"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserToken_token_hash_key" ON "UserToken"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "Role_public_id_key" ON "Role"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Role_code_key" ON "Role"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_public_id_key" ON "Permission"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_code_key" ON "Permission"("code");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_public_id_key" ON "RolePermission"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_role_id_permission_id_key" ON "RolePermission"("role_id", "permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_public_id_key" ON "UserRole"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_user_id_role_id_key" ON "UserRole"("user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "SystemParameter_public_id_key" ON "SystemParameter"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "SystemParameter_param_key_key" ON "SystemParameter"("param_key");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_public_id_key" ON "AuditLog"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_public_id_key" ON "ImportBatch"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_public_id_key" ON "UserDevice"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_fcm_token_key" ON "UserDevice"("fcm_token");

-- CreateIndex
CREATE INDEX "UserDevice_user_id_device_id_idx" ON "UserDevice"("user_id", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationLog_public_id_key" ON "NotificationLog"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "SyncQueueLog_public_id_key" ON "SyncQueueLog"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Currency_public_id_key" ON "Currency"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Currency_code_key" ON "Currency"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Rate_public_id_key" ON "Rate"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTerm_public_id_key" ON "PaymentTerm"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTermLine_public_id_key" ON "PaymentTermLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_public_id_key" ON "PaymentMethod"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_code_key" ON "PaymentMethod"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Tax_public_id_key" ON "Tax"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Tax_code_key" ON "Tax"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Partner_public_id_key" ON "Partner"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Partner_tax_id_key" ON "Partner"("tax_id");

-- CreateIndex
CREATE UNIQUE INDEX "CarBrand_public_id_key" ON "CarBrand"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "CarBrand_name_key" ON "CarBrand"("name");

-- CreateIndex
CREATE UNIQUE INDEX "CarModel_public_id_key" ON "CarModel"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "modelo_unico" ON "CarModel"("car_brand_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Engine_public_id_key" ON "Engine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "motor_unico" ON "Engine"("code", "displacement_l", "fuel_type");

-- CreateIndex
CREATE UNIQUE INDEX "Car_public_id_key" ON "Car"("public_id");

-- CreateIndex
CREATE INDEX "car_busqueda_anio" ON "Car"("car_model_id", "year_from", "year_to");

-- CreateIndex
CREATE UNIQUE INDEX "car_unico" ON "Car"("car_model_id", "year_from", "engine_id", "transmission", "version_trim") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "ClientCar_public_id_key" ON "ClientCar"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryUnitMeasure_public_id_key" ON "CategoryUnitMeasure"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UnitMeasure_public_id_key" ON "UnitMeasure"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "UnitMeasure_code_key" ON "UnitMeasure"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ProductCategory_public_id_key" ON "ProductCategory"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductCategory_slug_key" ON "ProductCategory"("slug");

-- CreateIndex
CREATE INDEX "categoria_menu" ON "ProductCategory"("parent_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_nombre_unico" ON "ProductCategory"("parent_id", "name") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "Product_public_id_key" ON "Product"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Product_internal_sku_key" ON "Product"("internal_sku");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalSource_public_id_key" ON "TechnicalSource"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalSource_replaces_source_id_key" ON "TechnicalSource"("replaces_source_id");

-- CreateIndex
CREATE UNIQUE INDEX "fuente_version_unica" ON "TechnicalSource"("title", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAlternateCode_public_id_key" ON "ProductAlternateCode"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "alt_code_unico" ON "ProductAlternateCode"("product_id", "alternate_code", "brand_reference") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "ProductEquivalence_public_id_key" ON "ProductEquivalence"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductEquivalence_product_id_equivalent_product_id_key" ON "ProductEquivalence"("product_id", "equivalent_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductCompatibility_public_id_key" ON "ProductCompatibility"("public_id");

-- CreateIndex
CREATE INDEX "compat_por_vehiculo" ON "ProductCompatibility"("car_id");

-- CreateIndex
CREATE INDEX "compat_por_motor" ON "ProductCompatibility"("engine_id");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeChunk_public_id_key" ON "KnowledgeChunk"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ControlQuery_public_id_key" ON "ControlQuery"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ControlQueryRun_public_id_key" ON "ControlQueryRun"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "AssistantQuery_public_id_key" ON "AssistantQuery"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_public_id_key" ON "Warehouse"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_code_key" ON "Warehouse"("code");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_public_id_key" ON "StockLocation"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_code_key" ON "StockLocation"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Lot_public_id_key" ON "Lot"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockQuant_public_id_key" ON "StockQuant"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "quant_unico" ON "StockQuant"("product_id", "location_id", "lot_id", "condition") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "StockReservation_public_id_key" ON "StockReservation"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "RepositionRule_public_id_key" ON "RepositionRule"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReasonStockMove_public_id_key" ON "ReasonStockMove"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReasonStockMove_code_key" ON "ReasonStockMove"("code");

-- CreateIndex
CREATE UNIQUE INDEX "StockPicking_public_id_key" ON "StockPicking"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockPicking_picking_number_key" ON "StockPicking"("picking_number");

-- CreateIndex
CREATE UNIQUE INDEX "StockMove_public_id_key" ON "StockMove"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockMove_reverses_move_id_key" ON "StockMove"("reverses_move_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockMoveLine_public_id_key" ON "StockMoveLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockInventoryCount_public_id_key" ON "StockInventoryCount"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockInventoryCountLine_public_id_key" ON "StockInventoryCountLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "StockLayer_public_id_key" ON "StockLayer"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_public_id_key" ON "Purchase"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_order_number_key" ON "Purchase"("order_number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_public_id_key" ON "PurchaseLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Promotion_public_id_key" ON "Promotion"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PromotionLine_public_id_key" ON "PromotionLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_public_id_key" ON "Sale"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_order_number_key" ON "Sale"("order_number");

-- CreateIndex
CREATE UNIQUE INDEX "SaleLine_public_id_key" ON "SaleLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_public_id_key" ON "Invoice"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_document_number_key" ON "Invoice"("document_number");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceLine_public_id_key" ON "InvoiceLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_public_id_key" ON "Payment"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentPartial_public_id_key" ON "PaymentPartial"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "POS_public_id_key" ON "POS"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "POS_code_key" ON "POS"("code");

-- CreateIndex
CREATE UNIQUE INDEX "POSSession_public_id_key" ON "POSSession"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "POSSessionLine_public_id_key" ON "POSSessionLine"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "WarrantyClaim_public_id_key" ON "WarrantyClaim"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "WarrantyClaim_claim_number_key" ON "WarrantyClaim"("claim_number");

-- CreateIndex
CREATE UNIQUE INDEX "ProcedureDocument_public_id_key" ON "ProcedureDocument"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcedureRoleAccess_public_id_key" ON "ProcedureRoleAccess"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "SupervisedPractice_public_id_key" ON "SupervisedPractice"("public_id");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSecurity" ADD CONSTRAINT "UserSecurity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserToken" ADD CONSTRAINT "UserToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "Permission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SystemParameter" ADD CONSTRAINT "SystemParameter_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDevice" ADD CONSTRAINT "UserDevice_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncQueueLog" ADD CONSTRAINT "SyncQueueLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncQueueLog" ADD CONSTRAINT "SyncQueueLog_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rate" ADD CONSTRAINT "Rate_from_currency_id_fkey" FOREIGN KEY ("from_currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rate" ADD CONSTRAINT "Rate_to_currency_id_fkey" FOREIGN KEY ("to_currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rate" ADD CONSTRAINT "Rate_registered_by_fkey" FOREIGN KEY ("registered_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTermLine" ADD CONSTRAINT "PaymentTermLine_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "PaymentTerm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Partner" ADD CONSTRAINT "Partner_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "PaymentTerm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarModel" ADD CONSTRAINT "CarModel_car_brand_id_fkey" FOREIGN KEY ("car_brand_id") REFERENCES "CarBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Car" ADD CONSTRAINT "Car_car_model_id_fkey" FOREIGN KEY ("car_model_id") REFERENCES "CarModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Car" ADD CONSTRAINT "Car_engine_id_fkey" FOREIGN KEY ("engine_id") REFERENCES "Engine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientCar" ADD CONSTRAINT "ClientCar_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientCar" ADD CONSTRAINT "ClientCar_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "Car"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "CategoryUnitMeasure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ProductCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "ProductCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_unit_measure_id_fkey" FOREIGN KEY ("unit_measure_id") REFERENCES "UnitMeasure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "Tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicalSource" ADD CONSTRAINT "TechnicalSource_replaces_source_id_fkey" FOREIGN KEY ("replaces_source_id") REFERENCES "TechnicalSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicalSource" ADD CONSTRAINT "TechnicalSource_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicalSource" ADD CONSTRAINT "TechnicalSource_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAlternateCode" ADD CONSTRAINT "ProductAlternateCode_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAlternateCode" ADD CONSTRAINT "ProductAlternateCode_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAlternateCode" ADD CONSTRAINT "ProductAlternateCode_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductEquivalence" ADD CONSTRAINT "ProductEquivalence_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductEquivalence" ADD CONSTRAINT "ProductEquivalence_equivalent_product_id_fkey" FOREIGN KEY ("equivalent_product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductEquivalence" ADD CONSTRAINT "ProductEquivalence_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductEquivalence" ADD CONSTRAINT "ProductEquivalence_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "ProductCompatibility_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "ProductCompatibility_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "Car"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "ProductCompatibility_engine_id_fkey" FOREIGN KEY ("engine_id") REFERENCES "Engine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "ProductCompatibility_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "ProductCompatibility_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_procedure_document_id_fkey" FOREIGN KEY ("procedure_document_id") REFERENCES "ProcedureDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQuery" ADD CONSTRAINT "ControlQuery_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQuery" ADD CONSTRAINT "ControlQuery_expected_product_id_fkey" FOREIGN KEY ("expected_product_id") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQuery" ADD CONSTRAINT "ControlQuery_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "ProductCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQuery" ADD CONSTRAINT "ControlQuery_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQueryRun" ADD CONSTRAINT "ControlQueryRun_control_query_id_fkey" FOREIGN KEY ("control_query_id") REFERENCES "ControlQuery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlQueryRun" ADD CONSTRAINT "ControlQueryRun_technical_source_id_fkey" FOREIGN KEY ("technical_source_id") REFERENCES "TechnicalSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantQuery" ADD CONSTRAINT "AssistantQuery_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantQuery" ADD CONSTRAINT "AssistantQuery_chosen_product_id_fkey" FOREIGN KEY ("chosen_product_id") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLocation" ADD CONSTRAINT "StockLocation_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLocation" ADD CONSTRAINT "StockLocation_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "StockLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lot" ADD CONSTRAINT "Lot_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockQuant" ADD CONSTRAINT "StockQuant_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockQuant" ADD CONSTRAINT "StockQuant_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockQuant" ADD CONSTRAINT "StockQuant_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "Lot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "SaleLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_consumed_move_id_fkey" FOREIGN KEY ("consumed_move_id") REFERENCES "StockMove"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepositionRule" ADD CONSTRAINT "RepositionRule_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepositionRule" ADD CONSTRAINT "RepositionRule_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepositionRule" ADD CONSTRAINT "RepositionRule_preferred_supplier_id_fkey" FOREIGN KEY ("preferred_supplier_id") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_dest_location_id_fkey" FOREIGN KEY ("dest_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_warranty_claim_id_fkey" FOREIGN KEY ("warranty_claim_id") REFERENCES "WarrantyClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_inventory_count_id_fkey" FOREIGN KEY ("inventory_count_id") REFERENCES "StockInventoryCount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_reason_id_fkey" FOREIGN KEY ("reason_id") REFERENCES "ReasonStockMove"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPicking" ADD CONSTRAINT "StockPicking_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_picking_id_fkey" FOREIGN KEY ("picking_id") REFERENCES "StockPicking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_dest_location_id_fkey" FOREIGN KEY ("dest_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_purchase_line_id_fkey" FOREIGN KEY ("purchase_line_id") REFERENCES "PurchaseLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "SaleLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_reverses_move_id_fkey" FOREIGN KEY ("reverses_move_id") REFERENCES "StockMove"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMoveLine" ADD CONSTRAINT "StockMoveLine_stock_move_id_fkey" FOREIGN KEY ("stock_move_id") REFERENCES "StockMove"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMoveLine" ADD CONSTRAINT "StockMoveLine_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "Lot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMoveLine" ADD CONSTRAINT "StockMoveLine_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMoveLine" ADD CONSTRAINT "StockMoveLine_dest_location_id_fkey" FOREIGN KEY ("dest_location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCount" ADD CONSTRAINT "StockInventoryCount_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCount" ADD CONSTRAINT "StockInventoryCount_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCount" ADD CONSTRAINT "StockInventoryCount_counted_by_fkey" FOREIGN KEY ("counted_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCount" ADD CONSTRAINT "StockInventoryCount_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCountLine" ADD CONSTRAINT "StockInventoryCountLine_inventory_count_id_fkey" FOREIGN KEY ("inventory_count_id") REFERENCES "StockInventoryCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCountLine" ADD CONSTRAINT "StockInventoryCountLine_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCountLine" ADD CONSTRAINT "StockInventoryCountLine_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "Lot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockInventoryCountLine" ADD CONSTRAINT "StockInventoryCountLine_reason_id_fkey" FOREIGN KEY ("reason_id") REFERENCES "ReasonStockMove"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLayer" ADD CONSTRAINT "StockLayer_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLayer" ADD CONSTRAINT "StockLayer_stock_move_id_fkey" FOREIGN KEY ("stock_move_id") REFERENCES "StockMove"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_rate_id_fkey" FOREIGN KEY ("rate_id") REFERENCES "Rate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Promotion" ADD CONSTRAINT "Promotion_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionLine" ADD CONSTRAINT "PromotionLine_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "Promotion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionLine" ADD CONSTRAINT "PromotionLine_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_pos_session_id_fkey" FOREIGN KEY ("pos_session_id") REFERENCES "POSSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "PaymentTerm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_rate_id_fkey" FOREIGN KEY ("rate_id") REFERENCES "Rate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_credit_override_by_fkey" FOREIGN KEY ("credit_override_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_delivered_by_fkey" FOREIGN KEY ("delivered_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_promotion_line_id_fkey" FOREIGN KEY ("promotion_line_id") REFERENCES "PromotionLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_warranty_claim_id_fkey" FOREIGN KEY ("warranty_claim_id") REFERENCES "WarrantyClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_rate_id_fkey" FOREIGN KEY ("rate_id") REFERENCES "Rate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "Tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_pos_session_id_fkey" FOREIGN KEY ("pos_session_id") REFERENCES "POSSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_rate_id_fkey" FOREIGN KEY ("rate_id") REFERENCES "Rate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reported_by_fkey" FOREIGN KEY ("reported_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPartial" ADD CONSTRAINT "PaymentPartial_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPartial" ADD CONSTRAINT "PaymentPartial_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPartial" ADD CONSTRAINT "PaymentPartial_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POS" ADD CONSTRAINT "POS_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSession" ADD CONSTRAINT "POSSession_pos_id_fkey" FOREIGN KEY ("pos_id") REFERENCES "POS"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSession" ADD CONSTRAINT "POSSession_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSession" ADD CONSTRAINT "POSSession_difference_authorized_by_fkey" FOREIGN KEY ("difference_authorized_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSessionLine" ADD CONSTRAINT "POSSessionLine_pos_session_id_fkey" FOREIGN KEY ("pos_session_id") REFERENCES "POSSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSessionLine" ADD CONSTRAINT "POSSessionLine_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POSSessionLine" ADD CONSTRAINT "POSSessionLine_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "Currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "SaleLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_evaluated_by_fkey" FOREIGN KEY ("evaluated_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcedureDocument" ADD CONSTRAINT "ProcedureDocument_replaces_document_id_fkey" FOREIGN KEY ("replaces_document_id") REFERENCES "ProcedureDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcedureDocument" ADD CONSTRAINT "ProcedureDocument_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcedureRoleAccess" ADD CONSTRAINT "ProcedureRoleAccess_procedure_document_id_fkey" FOREIGN KEY ("procedure_document_id") REFERENCES "ProcedureDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcedureRoleAccess" ADD CONSTRAINT "ProcedureRoleAccess_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupervisedPractice" ADD CONSTRAINT "SupervisedPractice_trainee_user_id_fkey" FOREIGN KEY ("trainee_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupervisedPractice" ADD CONSTRAINT "SupervisedPractice_supervisor_user_id_fkey" FOREIGN KEY ("supervisor_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupervisedPractice" ADD CONSTRAINT "SupervisedPractice_procedure_document_id_fkey" FOREIGN KEY ("procedure_document_id") REFERENCES "ProcedureDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===================================================================
-- Restricciones que Prisma no expresa (prisma/sql/constraints.sql)
-- ===================================================================
ALTER TABLE "Engine" ADD CONSTRAINT "motor_cilindrada" CHECK (displacement_l > 0);
ALTER TABLE "Engine" ADD CONSTRAINT "motor_cilindros" CHECK (cylinders IS NULL OR cylinders > 0);
ALTER TABLE "Car" ADD CONSTRAINT "car_anios" CHECK (year_to IS NULL OR year_to >= year_from);
ALTER TABLE "ProductCategory" ADD CONSTRAINT "categoria_no_es_su_padre" CHECK (parent_id IS NULL OR parent_id <> id);
ALTER TABLE "TechnicalSource" ADD CONSTRAINT "fuente_no_se_reemplaza" CHECK (replaces_source_id <> id);
ALTER TABLE "TechnicalSource" ADD CONSTRAINT "fuente_activa_publicada" CHECK (NOT is_active OR (control_queries_passed AND published_by IS NOT NULL AND published_at IS NOT NULL));
CREATE UNIQUE INDEX "equiv_par_unico" ON "ProductEquivalence" (LEAST(product_id, equivalent_product_id), GREATEST(product_id, equivalent_product_id)) WHERE "is_bidirectional";
ALTER TABLE "ProductEquivalence" ADD CONSTRAINT "equiv_distinta" CHECK (product_id <> equivalent_product_id);
CREATE UNIQUE INDEX "compat_unica" ON "ProductCompatibility" ("product_id", "car_id", "determinant_variable_value") NULLS NOT DISTINCT WHERE "car_id" IS NOT NULL;
CREATE UNIQUE INDEX "compat_motor_unica" ON "ProductCompatibility" ("product_id", "engine_id", "determinant_variable_value") NULLS NOT DISTINCT WHERE "engine_id" IS NOT NULL;
ALTER TABLE "ProductCompatibility" ADD CONSTRAINT "compat_vehiculo_o_motor" CHECK ((car_id IS NULL) <> (engine_id IS NULL));
ALTER TABLE "ControlQueryRun" ADD CONSTRAINT "corrida_passed_coherente" CHECK (passed = COALESCE(hit_rank <= 3, false));
ALTER TABLE "ControlQueryRun" ADD CONSTRAINT "corrida_rank_valido" CHECK (hit_rank IS NULL OR hit_rank >= 1);
ALTER TABLE "StockLocation" ADD CONSTRAINT "ubicacion_vendible_interna" CHECK (NOT is_sellable OR location_type = 'INTERNAL');
ALTER TABLE "StockQuant" ADD CONSTRAINT "quant_cantidades" CHECK (qty_on_hand >= 0 AND qty_reserved >= 0 AND qty_reserved <= qty_on_hand);
ALTER TABLE "StockReservation" ADD CONSTRAINT "reserva_qty" CHECK (qty > 0);
ALTER TABLE "StockReservation" ADD CONSTRAINT "reserva_estado" CHECK ((status = 'CONSUMED') = (consumed_move_id IS NOT NULL) AND ((status = 'RELEASED') = (release_reason IS NOT NULL)));
CREATE UNIQUE INDEX "picking_salida_unica" ON "StockPicking" ("sale_id") WHERE "picking_type" = 'OUTGOING_SALE' AND "status" <> 'CANCELLED';
ALTER TABLE "StockPicking" ADD CONSTRAINT "picking_documento_origen" CHECK ((picking_type <> 'INCOMING_PURCHASE' OR purchase_id IS NOT NULL) AND (picking_type <> 'INCOMING_RETURN' OR warranty_claim_id IS NOT NULL) AND (picking_type <> 'OUTGOING_SALE' OR sale_id IS NOT NULL));
ALTER TABLE "StockMove" ADD CONSTRAINT "move_qty" CHECK (expected_qty >= 0 AND done_qty >= 0);
ALTER TABLE "StockMove" ADD CONSTRAINT "move_una_linea" CHECK (NOT (purchase_line_id IS NOT NULL AND sale_line_id IS NOT NULL));
ALTER TABLE "StockInventoryCount" ADD CONSTRAINT "conteo_aprobado" CHECK (status <> 'APPROVED' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL));
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "linea_compra_qty" CHECK (ordered_qty > 0 AND received_qty >= 0);
ALTER TABLE "Invoice" ADD CONSTRAINT "nota_con_original" CHECK (type = 'FC' OR parent_id IS NOT NULL);
ALTER TABLE "Payment" ADD CONSTRAINT "pago_estado" CHECK ((status <> 'VERIFIED' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)) AND (status <> 'REJECTED' OR rejection_reason IS NOT NULL));
ALTER TABLE "POSSessionLine" ADD CONSTRAINT "arqueo_diferencia" CHECK (difference_amount = counted_amount - expected_amount);
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "reclamo_qty" CHECK (claimed_qty > 0);
CREATE INDEX "product_embedding_hnsw_idx" ON "Product" USING hnsw ("embedding" vector_cosine_ops) WHERE "is_active" AND "embedding" IS NOT NULL;
CREATE INDEX "knowledge_embedding_hnsw_idx" ON "KnowledgeChunk" USING hnsw ("embedding" vector_cosine_ops) WHERE "is_active";
CREATE INDEX "knowledge_search_gin_idx" ON "KnowledgeChunk" USING gin ("content_tsv") WHERE "is_active";
