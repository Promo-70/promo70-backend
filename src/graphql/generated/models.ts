// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { BigIntScalar, DecimalScalar } from '../scalars.js';
import {
  ProductFitmentType,
  EngineFuelType,
  TransmissionType,
  DriveType,
  PartnerType,
  CustomerCategory,
  SaleStatus,
  DeliveryType,
  FulfillmentStatus,
  PurchaseStatus,
  StockLocationType,
  ItemCondition,
  PickingType,
  PickingStatus,
  InventoryCountStatus,
  InvoiceType,
  PaymentStatus,
  WarrantyStatus,
  SyncOperationStatus,
  POSSessionStatus,
  UnitMeasureType,
  SalesChannel,
  ReservationStatus,
  UserTokenType,
  DevicePlatform,
  NotificationType,
  AssistantQueryStatus,
  ImportStatus,
} from './enums.js';

@ObjectType("User")
export class User {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true, description: "Ficha de partner del usuario: un trigger la crea al insertar el usuario (GC-04)" })
  partnerId?: bigint | null;

  @Field(() => String, { name: "username" })
  username!: string;

  @Field(() => String, { name: "email" })
  email!: string;

  @Field(() => String, { name: "fullName" })
  fullName!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Role")
export class Role {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "Ej: VENDEDOR, CAJERO, ALMACENISTA, CATALOGO, GERENTE" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Permission")
export class Permission {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "Ej: purchase.approve, stock.adjust, credit.override" })
  code!: string;

  @Field(() => String, { name: "module" })
  module!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("RolePermission")
export class RolePermission {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;

  @Field(() => BigIntScalar, { name: "permissionId" })
  permissionId!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("UserRole")
export class UserRole {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId" })
  userId!: bigint;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;

  @Field(() => BigIntScalar, { name: "assignedBy", nullable: true })
  assignedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "assignedAt" })
  assignedAt!: Date;
}

@ObjectType("SystemParameter")
export class SystemParameter {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "paramKey", description: "Ej: CASH_DIFF_TOLERANCE_USD, OFFLINE_MAX_TTL_HOURS, BUSINESS_CONTACT_INFO" })
  paramKey!: string;

  @Field(() => String, { name: "paramValue" })
  paramValue!: string;

  @Field(() => String, { name: "dataType", description: "STRING, DECIMAL, INT, JSON, BOOL" })
  dataType!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => BigIntScalar, { name: "updatedBy", nullable: true })
  updatedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("AuditLog", { description: "Solo inserción; nunca se modifica ni se borra (RNF-02). Tabla PostgreSQL con índice por created_at" })
export class AuditLog {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true, description: "Nulo solo en tareas automáticas del sistema; un usuario con registros no se borra (restrict)" })
  userId?: bigint | null;

  @Field(() => String, { name: "action", description: "CREATE, UPDATE, CANCEL, APPROVE, LOGIN, IMPORT…" })
  action!: string;

  @Field(() => String, { name: "entityName", description: "Tabla afectada, ej: Sale, Rate, StockPicking" })
  entityName!: string;

  @Field(() => String, { name: "entityPublicId" })
  entityPublicId!: string;

  @Field(() => GraphQLJSON, { name: "oldValues", nullable: true })
  oldValues?: unknown | null;

  @Field(() => GraphQLJSON, { name: "newValues", nullable: true })
  newValues?: unknown | null;

  @Field(() => String, { name: "reason", nullable: true, description: "Motivo exigido en anulaciones, ajustes y rechazos (RN-18)" })
  reason?: string | null;

  @Field(() => String, { name: "traceId", description: "Identificador de traza de la solicitud" })
  traceId!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("ImportBatch")
export class ImportBatch {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "importType", description: "PRODUCTS, CARS, COMPATIBILITIES, PARTNERS, PRICES, INITIAL_STOCK" })
  importType!: string;

  @Field(() => String, { name: "fileUrl", description: "Archivo CSV en Cloudflare R2" })
  fileUrl!: string;

  @Field(() => ImportStatus, { name: "status" })
  status!: ImportStatus;

  @Field(() => Int, { name: "totalRows" })
  totalRows!: number;

  @Field(() => Int, { name: "errorRows" })
  errorRows!: number;

  @Field(() => GraphQLJSON, { name: "errorReport", nullable: true, description: "Errores por fila y campo" })
  errorReport?: unknown | null;

  @Field(() => GraphQLJSON, { name: "summary", nullable: true, description: "Simulación: registros a crear y a actualizar por tipo (PL-19)" })
  summary?: unknown | null;

  @Field(() => String, { name: "fileHash", nullable: true, description: "SHA-256 del archivo: no se importa dos veces el mismo (PL-19)" })
  fileHash?: string | null;

  @Field(() => BigIntScalar, { name: "uploadedBy" })
  uploadedBy!: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "importedAt", nullable: true })
  importedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("UserDevice")
export class UserDevice {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId" })
  userId!: bigint;

  @Field(() => String, { name: "fcmToken", description: "Token de registro de Firebase Cloud Messaging" })
  fcmToken!: string;

  @Field(() => String, { name: "deviceId", description: "Vinculable con SyncQueueLog" })
  deviceId!: string;

  @Field(() => DevicePlatform, { name: "platform" })
  platform!: DevicePlatform;

  @Field(() => String, { name: "appVersion", nullable: true })
  appVersion?: string | null;

  @Field(() => Boolean, { name: "isActive", description: "false si FCM informa token inválido" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "lastActiveAt" })
  lastActiveAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("NotificationLog")
export class NotificationLog {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId", description: "Solo personal del negocio" })
  userId!: bigint;

  @Field(() => NotificationType, { name: "notificationType" })
  notificationType!: NotificationType;

  @Field(() => String, { name: "title" })
  title!: string;

  @Field(() => String, { name: "body" })
  body!: string;

  @Field(() => String, { name: "referenceEntity", nullable: true, description: "Product, Purchase, StockInventoryCount, Sale" })
  referenceEntity?: string | null;

  @Field(() => String, { name: "referenceId", nullable: true, description: "public_id del registro para abrirlo desde el aviso" })
  referenceId?: string | null;

  @Field(() => GraphQLJSON, { name: "dataPayload", nullable: true })
  dataPayload?: unknown | null;

  @Field(() => Boolean, { name: "isRead" })
  isRead!: boolean;

  @Field(() => GraphQLISODateTime, { name: "sentAt", description: "Hora en que el aviso entra a la bandeja (con la operación que lo origina); el push FCM sale después del commit y su resultado queda en los logs" })
  sentAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "readAt", nullable: true })
  readAt?: Date | null;
}

@ObjectType("SyncQueueLog")
export class SyncQueueLog {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7 generado en el dispositivo móvil offline" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId" })
  userId!: bigint;

  @Field(() => String, { name: "deviceId" })
  deviceId!: string;

  @Field(() => String, { name: "operationType", description: "RECEIPT, INVENTORY_COUNT, QUICK_ORDER" })
  operationType!: string;

  @Field(() => GraphQLJSON, { name: "payload" })
  payload!: unknown;

  @Field(() => SyncOperationStatus, { name: "status" })
  status!: SyncOperationStatus;

  @Field(() => String, { name: "conflictReason", nullable: true })
  conflictReason?: string | null;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdOfflineAt" })
  createdOfflineAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "syncedAt" })
  syncedAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Currency")
export class Currency {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "USD (Principal), VES" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "symbol" })
  symbol!: string;

  @Field(() => Boolean, { name: "isBase", description: "true para USD según RN-05" })
  isBase!: boolean;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Rate", { description: "GC-01: una tasa por fecha efectiva; la vigente es la de effective_date más reciente no futura. Solo se corrige o borra mientras ningún documento la usa" })
export class Rate {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "fromCurrencyId", description: "USD" })
  fromCurrencyId!: bigint;

  @Field(() => BigIntScalar, { name: "toCurrencyId", description: "VES" })
  toCurrencyId!: bigint;

  @Field(() => DecimalScalar, { name: "rateValue", description: "Tasa oficial BCV (RN-05)" })
  rateValue!: string;

  @Field(() => GraphQLISODateTime, { name: "effectiveDate" })
  effectiveDate!: Date;

  @Field(() => BigIntScalar, { name: "registeredBy" })
  registeredBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("PaymentTerm")
export class PaymentTerm {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "name", description: "Ej: Contado, Crédito 7 días, Crédito 15 días" })
  name!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PaymentTermLine")
export class PaymentTermLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "termId" })
  termId!: bigint;

  @Field(() => DecimalScalar, { name: "percent" })
  percent!: string;

  @Field(() => Int, { name: "daysDue" })
  daysDue!: number;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("PaymentMethod")
export class PaymentMethod {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "currencyId", description: "Moneda nativa del medio (USD o VES) para RN-20" })
  currencyId!: bigint;

  @Field(() => String, { name: "code", description: "CASH_USD, CASH_VES, ZELLE, PAGO_MOVIL, TRANSFER_VES, POS_CARD" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "requiresReference", description: "true para pagos electrónicos según RN-06" })
  requiresReference!: boolean;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Tax", { description: "Impuesto del comprobante interno; el negocio emite su factura fiscal aparte (RF-05.5).\nv2.8: el precio de venta es sin impuesto; el porcentaje del impuesto activo del producto (Product.tax_id) se suma\nencima en cotizaciones y ventas y se congela en SaleLine. Sin impuesto o inactivo: exento." })
export class Tax {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => DecimalScalar, { name: "percentage" })
  percentage!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Partner", { description: "customers (1) and suppliers (2)" })
export class Partner {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "taxId", nullable: true, description: "RIF o Cédula; nulo en la ficha creada al registrar un usuario hasta que se completa (GC-04)" })
  taxId?: string | null;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => PartnerType, { name: "partnerType", description: "customers (1) and suppliers (2)" })
  partnerType!: PartnerType;

  @Field(() => CustomerCategory, { name: "customerCategory", nullable: true, description: "Relevante para perfiles móviles (4.1) y para elegir la lista de precios por defecto (v2.4)" })
  customerCategory?: CustomerCategory | null;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true, description: "v2.4: lista asignada a este cliente; si es nula se usa la lista de su customer_category" })
  priceListId?: bigint | null;

  @Field(() => String, { name: "email", nullable: true })
  email?: string | null;

  @Field(() => String, { name: "phone", nullable: true })
  phone?: string | null;

  @Field(() => String, { name: "address", nullable: true })
  address?: string | null;

  @Field(() => DecimalScalar, { name: "creditLimitUsd" })
  creditLimitUsd!: string;

  @Field(() => DecimalScalar, { name: "currentBalanceUsd", description: "Saldo deudor acumulado" })
  currentBalanceUsd!: string;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint | null;

  @Field(() => Int, { name: "supplierLeadTimeDays", nullable: true })
  supplierLeadTimeDays?: number | null;

  @Field(() => String, { name: "supplierConditions", nullable: true })
  supplierConditions?: string | null;

  @Field(() => Boolean, { name: "acceptsMarketingContact" })
  acceptsMarketingContact!: boolean;

  @Field(() => GraphQLISODateTime, { name: "marketingConsentUpdatedAt", nullable: true })
  marketingConsentUpdatedAt?: Date | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("CarBrand")
export class CarBrand {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "name", description: "Ej: Toyota, Chevrolet, Ford, Mazda" })
  name!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("CarModel", { description: "v2.3: modelo comercial de una marca. Evita duplicar el nombre del modelo en cada motorización y alimenta el filtro Marca > Modelo" })
export class CarModel {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "carBrandId" })
  carBrandId!: bigint;

  @Field(() => String, { name: "name", description: "Ej: Corolla, Aveo, Fiesta" })
  name!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Engine", { description: "v2.3: motorización como entidad propia (RF-01.2). Un mismo motor se comparte entre modelos (ej: 1ZZ-FE en Corolla y Celica), así las piezas de motor se asocian una sola vez" })
export class Engine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "Código del fabricante ej: 1ZZ-FE, F16D3, Z-TEC" })
  code!: string;

  @Field(() => String, { name: "manufacturer", nullable: true, description: "Fabricante del motor si difiere de la marca del vehículo" })
  manufacturer?: string | null;

  @Field(() => DecimalScalar, { name: "displacementL", description: "Cilindrada en litros ej: 1.8" })
  displacementL!: string;

  @Field(() => Int, { name: "cylinders", nullable: true, description: "Ej: 4, 6, 8" })
  cylinders?: number | null;

  @Field(() => String, { name: "valveTrain", nullable: true, description: "Ej: SOHC, DOHC" })
  valveTrain?: string | null;

  @Field(() => EngineFuelType, { name: "fuelType" })
  fuelType!: EngineFuelType;

  @Field(() => String, { name: "aspiration", nullable: true, description: "Atmosférico, Turbo" })
  aspiration?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Car", { description: "Aplicación vehicular: cada combinación modelo + años + motor + transmisión + tracción + versión es un vehículo independiente (criterio de RockAuto y de la compatibilidad por pieza). No hay vehículo padre con variantes" })
export class Car {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "carModelId", description: "v2.3: reemplaza car_brand_id + model (la marca se obtiene por CarModel)" })
  carModelId!: bigint;

  @Field(() => Int, { name: "yearFrom" })
  yearFrom!: number;

  @Field(() => Int, { name: "yearTo", nullable: true })
  yearTo?: number | null;

  @Field(() => BigIntScalar, { name: "engineId", description: "v2.3: reemplaza engine varchar. Motorización (RF-01.2)" })
  engineId!: bigint;

  @Field(() => TransmissionType, { name: "transmission", nullable: true, description: "Automática, sincrónica o dual" })
  transmission?: TransmissionType | null;

  @Field(() => DriveType, { name: "driveType", nullable: true, description: "Tracción: 4x2, 4x4 o integral" })
  driveType?: DriveType | null;

  @Field(() => String, { name: "versionTrim", nullable: true, description: "Versión o serie" })
  versionTrim?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("ClientCar")
export class ClientCar {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "partnerId" })
  partnerId!: bigint;

  @Field(() => BigIntScalar, { name: "carId" })
  carId!: bigint;

  @Field(() => String, { name: "licensePlate", nullable: true })
  licensePlate?: string | null;

  @Field(() => String, { name: "vin", nullable: true })
  vin?: string | null;

  @Field(() => String, { name: "alias", nullable: true, description: "Ej: Camioneta del taller, Corolla Blanco" })
  alias?: string | null;

  @Field(() => String, { name: "notes", nullable: true })
  notes?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("CategoryUnitMeasure")
export class CategoryUnitMeasure {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("UnitMeasure")
export class UnitMeasure {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "categoryId" })
  categoryId!: bigint;

  @Field(() => String, { name: "code", description: "UND, PAR, KIT, LT, JGO" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "allowDecimals" })
  allowDecimals!: boolean;

  @Field(() => UnitMeasureType, { name: "type" })
  type!: UnitMeasureType;

  @Field(() => DecimalScalar, { name: "equivalent", nullable: true })
  equivalent?: string | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("ProductCategory", { description: "Árbol estilo RockAuto: sistema (Motor, Tren delantero, Combustible, Frenos) > grupo > tipo de pieza (ej: Combustible > Tanque de gasolina). Tras filtrar por vehículo, el menú muestra solo las ramas con productos compatibles o universales" })
export class ProductCategory {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint | null;

  @Field(() => String, { name: "name", description: "Ej: Frenos, Suspensión, Motor, Eléctrico" })
  name!: string;

  @Field(() => String, { name: "slug", description: "v2.3: identificador para URL y filtros ej: motor/filtros/filtro-de-aceite" })
  slug!: string;

  @Field(() => Int, { name: "sortOrder", description: "v2.3: orden en el menú de categorías" })
  sortOrder!: number;

  @Field(() => Int, { name: "warrantyCoverageDays", description: "Plazo de cobertura por categoría según RN-11" })
  warrantyCoverageDays!: number;

  @Field(() => String, { name: "determinantVariableName", nullable: true, description: "Variable técnica exigida en búsquedas ambiguas (RN-01) ej: Diámetro disco / Nro Dientes" })
  determinantVariableName?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Manufacturer", { description: "Fabricante o marca de los productos, tanto repuestos específicos como genéricos (aceites, bombillos, aditivos)" })
export class Manufacturer {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "name", description: "Ej: Denso, Gabriel, Moog, Shell, Philips" })
  name!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Product")
export class Product {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "categoryId" })
  categoryId!: bigint;

  @Field(() => BigIntScalar, { name: "unitMeasureId" })
  unitMeasureId!: bigint;

  @Field(() => BigIntScalar, { name: "taxId", nullable: true })
  taxId?: bigint | null;

  @Field(() => String, { name: "oemCode", description: "Código original OEM (RF-01.1)" })
  oemCode!: string;

  @Field(() => String, { name: "internalSku", description: "Código interno / código de barras en almacén" })
  internalSku!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => BigIntScalar, { name: "manufacturerId", description: "Fabricante del repuesto o del producto genérico" })
  manufacturerId!: bigint;

  @Field(() => ProductFitmentType, { name: "fitmentType", description: "UNIVERSAL: aparece en la búsqueda por vehículo de su categoría sin filas de compatibilidad. SPECIFIC sin compatibilidades = pendiente de cargar, no se muestra en búsqueda por vehículo (v2.3)" })
  fitmentType!: ProductFitmentType;

  @Field(() => GraphQLJSON, { name: "technicalSpecs", nullable: true, description: "Atributos técnicos clave-valor para validar RN-01. En universales guarda la especificación que define el uso (ej: {\"viscosidad\":\"15W40\"}, {\"tipo_bombillo\":\"H4\"})" })
  technicalSpecs?: unknown | null;

  @Field(() => DecimalScalar, { name: "priceUsd", description: "Precio de lista en USD" })
  priceUsd!: string;

  @Field(() => DecimalScalar, { name: "costUsd", nullable: true, description: "Oculto al público (RN-19)" })
  costUsd?: string | null;

  @Field(() => DecimalScalar, { name: "qtyAvailable", description: "Copia de lectura rápida; la fuente de verdad es StockQuant y se recalcula en la misma transacción" })
  qtyAvailable!: string;

  @Field(() => DecimalScalar, { name: "qtyReserved", description: "Reservado en pedidos en curso" })
  qtyReserved!: string;

  @Field(() => DecimalScalar, { name: "qtyInCustody", description: "Excluido de la venta por garantía/devolución" })
  qtyInCustody!: string;

  @Field(() => DecimalScalar, { name: "qtyDamaged", description: "Excluido de la venta por daño" })
  qtyDamaged!: string;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("TechnicalSource")
export class TechnicalSource {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "title", description: "Ej: Catálogo Denso 2026, Manual Equivalencias Gabriel" })
  title!: string;

  @Field(() => String, { name: "sourceType", description: "SUPPLIER_CATALOG, OEM_MANUAL, INTERNAL_VERIFIED_CASE" })
  sourceType!: string;

  @Field(() => String, { name: "version" })
  version!: string;

  @Field(() => String, { name: "fileUrl", nullable: true, description: "Ruta al documento PDF/corpus cargado" })
  fileUrl?: string | null;

  @Field(() => BigIntScalar, { name: "replacesSourceId", nullable: true, description: "Trazabilidad de versión reemplazada (SE-04)" })
  replacesSourceId?: bigint | null;

  @Field(() => Boolean, { name: "controlQueriesPassed", description: "Resultado de ControlQueryRun: 90 % de aciertos en los tres primeros (RN-25)" })
  controlQueriesPassed!: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true, description: "Responsable que activa la fuente (RN-25)" })
  publishedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "retiredAt", nullable: true, description: "Retiro al ser reemplazada" })
  retiredAt?: Date | null;

  @Field(() => Boolean, { name: "isActive", description: "Se activa solo publicada y con control aprobado (F2)" })
  isActive!: boolean;

  @Field(() => BigIntScalar, { name: "uploadedBy" })
  uploadedBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("ProductAlternateCode")
export class ProductAlternateCode {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => String, { name: "alternateCode" })
  alternateCode!: string;

  @Field(() => String, { name: "brandReference", nullable: true })
  brandReference?: string | null;

  @Field(() => BigIntScalar, { name: "technicalSourceId", description: "Fuente obligatoria según RN-02" })
  technicalSourceId!: bigint;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("ProductEquivalence")
export class ProductEquivalence {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "equivalentProductId" })
  equivalentProductId!: bigint;

  @Field(() => BigIntScalar, { name: "technicalSourceId", description: "Fuente obligatoria (RN-02)" })
  technicalSourceId!: bigint;

  @Field(() => String, { name: "notes", nullable: true })
  notes?: string | null;

  @Field(() => Boolean, { name: "isBidirectional" })
  isBidirectional!: boolean;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("ProductCompatibility", { description: "Búsqueda por vehículo X (v2.3): productos con car_id = X, más los de engine_id = X.engine_id, más los UNIVERSAL de la categoría elegida" })
export class ProductCompatibility {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId", description: "Solo productos con fitment_type = SPECIFIC (validación en backend / trigger)" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "carId", nullable: true, description: "Compatibilidad con un vehículo concreto" })
  carId?: bigint | null;

  @Field(() => BigIntScalar, { name: "engineId", nullable: true, description: "v2.3: compatibilidad con todo vehículo que lleve este motor (filtros, correas, bujías, empacaduras)" })
  engineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "technicalSourceId", description: "Fuente técnica obligatoria (RN-02)" })
  technicalSourceId!: bigint;

  @Field(() => String, { name: "determinantVariableValue", nullable: true, description: "Valor de la variable que define ProductCategory.determinant_variable_name (una por categoría). Obligatorio si la categoría define variable; nulo si no (validación en backend). Ej: Delantero Derecho, 90A" })
  determinantVariableValue?: string | null;

  @Field(() => String, { name: "notes", nullable: true })
  notes?: string | null;

  @Field(() => BigIntScalar, { name: "verifiedBy" })
  verifiedBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("KnowledgeChunk")
export class KnowledgeChunk {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint | null;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true, description: "Exactamente uno de los dos orígenes" })
  procedureDocumentId?: bigint | null;

  @Field(() => Int, { name: "page", nullable: true })
  page?: number | null;

  @Field(() => String, { name: "section", nullable: true })
  section?: string | null;

  @Field(() => String, { name: "content", description: "Fragmento de ~400 tokens en Markdown" })
  content!: string;

  @Field(() => GraphQLJSON, { name: "metadata", nullable: true, description: "Marca, categoría y códigos mencionados" })
  metadata?: unknown | null;

  @Field(() => Boolean, { name: "isActive", description: "false al retirarse la versión de su fuente" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("ControlQuery")
export class ControlQuery {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "technicalSourceId" })
  technicalSourceId!: bigint;

  @Field(() => String, { name: "question" })
  question!: string;

  @Field(() => BigIntScalar, { name: "expectedProductId", nullable: true })
  expectedProductId?: bigint | null;

  @Field(() => String, { name: "expectedReference", nullable: true, description: "Página o código que debe recuperarse" })
  expectedReference?: string | null;

  @Field(() => BigIntScalar, { name: "categoryId", nullable: true, description: "Permite estratificar las consultas por categoría" })
  categoryId?: bigint | null;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("ControlQueryRun")
export class ControlQueryRun {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "controlQueryId" })
  controlQueryId!: bigint;

  @Field(() => BigIntScalar, { name: "technicalSourceId", description: "Revisión de la fuente evaluada (F3)" })
  technicalSourceId!: bigint;

  @Field(() => String, { name: "runBatchId", description: "Agrupa las 20 consultas de una corrida (F3)" })
  runBatchId!: string;

  @Field(() => String, { name: "embeddingModel", description: "Nombre y versión del modelo de embeddings; valor pendiente de confirmación del Líder IA (F3)" })
  embeddingModel!: string;

  @Field(() => Int, { name: "hitRank", nullable: true, description: "Posición del primer resultado correcto; nulo si no aparece" })
  hitRank?: number | null;

  @Field(() => Boolean, { name: "passed", description: "true si hit_rank <= 3" })
  passed!: boolean;

  @Field(() => GraphQLISODateTime, { name: "executedAt" })
  executedAt!: Date;
}

@ObjectType("AssistantQuery")
export class AssistantQuery {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true, description: "Nulo para visitantes" })
  userId?: bigint | null;

  @Field(() => SalesChannel, { name: "channel" })
  channel!: SalesChannel;

  @Field(() => String, { name: "inputType", description: "TEXT, VOICE, IMAGE" })
  inputType!: string;

  @Field(() => String, { name: "inputText", nullable: true, description: "Texto escrito o transcrito" })
  inputText?: string | null;

  @Field(() => GraphQLJSON, { name: "interpretation", nullable: true, description: "Datos extraídos de la consulta" })
  interpretation?: unknown | null;

  @Field(() => AssistantQueryStatus, { name: "status" })
  status!: AssistantQueryStatus;

  @Field(() => GraphQLJSON, { name: "candidates", nullable: true, description: "Candidatos con confianza y fuentes citadas" })
  candidates?: unknown | null;

  @Field(() => BigIntScalar, { name: "chosenProductId", nullable: true, description: "Decisión humana: candidato confirmado" })
  chosenProductId?: bigint | null;

  @Field(() => String, { name: "traceId" })
  traceId!: string;

  @Field(() => Int, { name: "responseMs", nullable: true })
  responseMs?: number | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Warehouse")
export class Warehouse {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "address", nullable: true })
  address?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("StockLocation")
export class StockLocation {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint | null;

  @Field(() => String, { name: "code", description: "Ej: PASILLO-A-EST-01, CUSTODIA-GARANTIA" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => StockLocationType, { name: "locationType" })
  locationType!: StockLocationType;

  @Field(() => Boolean, { name: "isSellable", description: "false para ubicaciones de custodia o dañados (RF-03.5)" })
  isSellable!: boolean;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("Lot")
export class Lot {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => String, { name: "lotNumber" })
  lotNumber!: string;

  @Field(() => GraphQLISODateTime, { name: "expirationDate", nullable: true })
  expirationDate?: Date | null;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockQuant")
export class StockQuant {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "locationId" })
  locationId!: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => ItemCondition, { name: "condition" })
  condition!: ItemCondition;

  @Field(() => DecimalScalar, { name: "qtyOnHand" })
  qtyOnHand!: string;

  @Field(() => DecimalScalar, { name: "qtyReserved" })
  qtyReserved!: string;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockReservation")
export class StockReservation {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "saleId" })
  saleId!: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId" })
  saleLineId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "locationId" })
  locationId!: bigint;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => ReservationStatus, { name: "status" })
  status!: ReservationStatus;

  @Field(() => GraphQLISODateTime, { name: "expiresAt", description: "Plazo configurable (RN-21, RF-03.6)" })
  expiresAt!: Date;

  @Field(() => String, { name: "releaseReason", nullable: true, description: "PAYMENT_REJECTED, ORDER_CANCELLED, EXPIRED" })
  releaseReason?: string | null;

  @Field(() => BigIntScalar, { name: "consumedMoveId", nullable: true, description: "Salida que consumió la reserva (D5)" })
  consumedMoveId?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("RepositionRule")
export class RepositionRule {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => BigIntScalar, { name: "preferredSupplierId", nullable: true })
  preferredSupplierId?: bigint | null;

  @Field(() => DecimalScalar, { name: "minQty", description: "Punto de pedido (SE-05)" })
  minQty!: string;

  @Field(() => DecimalScalar, { name: "maxQty" })
  maxQty!: string;

  @Field(() => DecimalScalar, { name: "rotationIndex", nullable: true, description: "Índice de rotación calculado (RF-02.2)" })
  rotationIndex?: string | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("ReasonStockMove")
export class ReasonStockMove {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "PURCHASE_IN, SALE_OUT, WARRANTY_CUSTODY, WARRANTY_RETURN, WARRANTY_SCRAP, WARRANTY_REPLACEMENT, SHRINKAGE_DAMAGE, COUNT_DIFF" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "requiresApproval", description: "true para ajustes y mermas según RN-10" })
  requiresApproval!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockPicking")
export class StockPicking {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7 generado por el cliente; clave de idempotencia" })
  publicId!: string;

  @Field(() => String, { name: "pickingNumber" })
  pickingNumber!: string;

  @Field(() => PickingType, { name: "pickingType" })
  pickingType!: PickingType;

  @Field(() => PickingStatus, { name: "status" })
  status!: PickingStatus;

  @Field(() => BigIntScalar, { name: "sourceLocationId", description: "Origen de la mercancía" })
  sourceLocationId!: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", description: "Destino de la mercancía" })
  destLocationId!: bigint;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true, description: "Obligatorio en recepciones de compra (RN-09)" })
  purchaseId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true, description: "Salida única al confirmar venta (RN-14)" })
  saleId?: bigint | null;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true, description: "Obligatorio en entradas por reclamo (RN-09)" })
  warrantyClaimId?: bigint | null;

  @Field(() => BigIntScalar, { name: "inventoryCountId", nullable: true, description: "Vínculo cuando proviene de ajuste aprobado (RN-10)" })
  inventoryCountId?: bigint | null;

  @Field(() => BigIntScalar, { name: "reasonId" })
  reasonId!: bigint;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true, description: "Supervisor que aprueba en caso de ajuste/merma (SE-08)" })
  approvedBy?: bigint | null;

  @Field(() => String, { name: "approvalReason", nullable: true })
  approvalReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "completedAt", nullable: true })
  completedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("StockMove")
export class StockMove {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "pickingId" })
  pickingId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "sourceLocationId" })
  sourceLocationId!: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId" })
  destLocationId!: bigint;

  @Field(() => DecimalScalar, { name: "expectedQty", description: "Cantidad ordenada o esperada (SE-07)" })
  expectedQty!: string;

  @Field(() => DecimalScalar, { name: "doneQty", description: "Cantidad física real recibida/movida" })
  doneQty!: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string | null;

  @Field(() => BigIntScalar, { name: "purchaseLineId", nullable: true, description: "Línea de compra que atiende (D4)" })
  purchaseLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true, description: "Línea de venta que atiende (D4)" })
  saleLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "reversesMoveId", nullable: true, description: "Movimiento que revierte (D4)" })
  reversesMoveId?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockMoveLine")
export class StockMoveLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "stockMoveId" })
  stockMoveId!: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => BigIntScalar, { name: "sourceLocationId" })
  sourceLocationId!: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId" })
  destLocationId!: bigint;

  @Field(() => ItemCondition, { name: "condition", description: "Disponible, dañada o en custodia (RF-03.2)" })
  condition!: ItemCondition;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => Boolean, { name: "scannedByCamera", description: "Trazabilidad de lectura móvil (SE-07)" })
  scannedByCamera!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockInventoryCount")
export class StockInventoryCount {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => BigIntScalar, { name: "locationId" })
  locationId!: bigint;

  @Field(() => InventoryCountStatus, { name: "status" })
  status!: InventoryCountStatus;

  @Field(() => BigIntScalar, { name: "countedBy" })
  countedBy!: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true, description: "Gerente/Supervisor que aprueba el ajuste (RN-10)" })
  reviewedBy?: bigint | null;

  @Field(() => String, { name: "investigationCause", nullable: true, description: "Causa documentada obligatoria para aprobar diferencias (RF-03.4)" })
  investigationCause?: string | null;

  @Field(() => GraphQLISODateTime, { name: "countedAt" })
  countedAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("StockInventoryCountLine")
export class StockInventoryCountLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "inventoryCountId" })
  inventoryCountId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => DecimalScalar, { name: "systemQty", description: "Existencia en sistema al momento del conteo" })
  systemQty!: string;

  @Field(() => DecimalScalar, { name: "countedQty", description: "Cantidad contada físicamente" })
  countedQty!: string;

  @Field(() => DecimalScalar, { name: "differenceQty", description: "counted_qty - system_qty" })
  differenceQty!: string;

  @Field(() => BigIntScalar, { name: "reasonId", nullable: true })
  reasonId?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("StockLayer")
export class StockLayer {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "stockMoveId" })
  stockMoveId!: bigint;

  @Field(() => DecimalScalar, { name: "initialQty" })
  initialQty!: string;

  @Field(() => DecimalScalar, { name: "remainingQty" })
  remainingQty!: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("Purchase")
export class Purchase {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "orderNumber" })
  orderNumber!: string;

  @Field(() => BigIntScalar, { name: "supplierId" })
  supplierId!: bigint;

  @Field(() => BigIntScalar, { name: "currencyId" })
  currencyId!: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint | null;

  @Field(() => DecimalScalar, { name: "exchangeRateValue" })
  exchangeRateValue!: string;

  @Field(() => PurchaseStatus, { name: "status" })
  status!: PurchaseStatus;

  @Field(() => String, { name: "justification", nullable: true, description: "Justificación de reposición (SE-06)" })
  justification?: string | null;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd" })
  taxTotalUsd!: string;

  @Field(() => DecimalScalar, { name: "totalUsd" })
  totalUsd!: string;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true, description: "Gerente que aprueba o rechaza (RF-02.4)" })
  reviewedBy?: bigint | null;

  @Field(() => String, { name: "reviewReason", nullable: true, description: "Motivo obligatorio en caso de rechazo (SE-06)" })
  reviewReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PurchaseLine")
export class PurchaseLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "purchaseId" })
  purchaseId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => DecimalScalar, { name: "orderedQty" })
  orderedQty!: string;

  @Field(() => DecimalScalar, { name: "receivedQty" })
  receivedQty!: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string | null;

  @Field(() => DecimalScalar, { name: "subtotalWithTaxUsd" })
  subtotalWithTaxUsd!: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("PriceList", { description: "v2.4: lista de precios en USD (moneda base, RN-05). Precio de un producto para un cliente y una cantidad:\n1. Lista (v2.7): la que se eligió en la venta (sales.priceList.override, solo entre las compatibles con el cliente) o, por defecto:\n   Partner.price_list_id; si no, la lista de su customer_category; si no, la primera por código de las permitidas para su\n   categoría (PriceListCustomerCategory). Solo listas activas y vigentes. Si no hay ninguna, Product.price_usd.\n2. Regla del producto con el mayor min_qty <= cantidad.\n3. Si no hay, regla de la categoría del producto más cercana en el árbol (la propia, luego sus padres) con el mayor min_qty <= cantidad.\n4. Si no hay, Product.price_usd ajustado por default_adjustment_pct.\nEl precio resultante se congela en SaleLine.unit_price_usd." })
export class PriceList {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "Ej: PUBLICO, TALLER, FLOTA, MAYORISTA" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => DecimalScalar, { name: "defaultAdjustmentPct", description: "Ajuste general sobre Product.price_usd: -10 = 10 % de descuento, 15 = 15 % de recargo" })
  defaultAdjustmentPct!: string;

  @Field(() => CustomerCategory, { name: "customerCategory", nullable: true, description: "Si se indica, es la lista por defecto de esa categoría de cliente (una lista por categoría)" })
  customerCategory?: CustomerCategory | null;

  @Field(() => GraphQLISODateTime, { name: "validFrom", nullable: true, description: "Inicio de vigencia; nulo = desde siempre" })
  validFrom?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "validTo", nullable: true, description: "Fin de vigencia; nulo = sin vencimiento" })
  validTo?: Date | null;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PriceListRule", { description: "v2.4: excepción de una lista. Exactamente un destino (producto o categoría) y exactamente un precio (fijo o %)" })
export class PriceListRule {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "priceListId", description: "Ref con delete: cascade al final de la tabla" })
  priceListId!: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true, description: "Excepción para un producto" })
  productId?: bigint | null;

  @Field(() => BigIntScalar, { name: "productCategoryId", nullable: true, description: "Excepción para una categoría y sus subcategorías" })
  productCategoryId?: bigint | null;

  @Field(() => DecimalScalar, { name: "minQty", description: "Cantidad mínima para aplicar la regla (precios por volumen)" })
  minQty!: string;

  @Field(() => DecimalScalar, { name: "fixedPriceUsd", nullable: true, description: "Precio exacto en USD" })
  fixedPriceUsd?: string | null;

  @Field(() => DecimalScalar, { name: "adjustmentPct", nullable: true, description: "Ajuste sobre Product.price_usd; reemplaza al default_adjustment_pct de la lista" })
  adjustmentPct?: string | null;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PriceListCustomerCategory", { description: "v2.7: categorías de cliente para las que se permite la lista. Las compatibles con un cliente son su lista asignada\n(Partner.price_list_id), la lista por defecto de su categoría (PriceList.customer_category) y las permitidas para su categoría." })
export class PriceListCustomerCategory {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "priceListId", description: "Ref con delete: cascade al final de la tabla" })
  priceListId!: bigint;

  @Field(() => CustomerCategory, { name: "customerCategory" })
  customerCategory!: CustomerCategory;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("Promotion")
export class Promotion {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime, { name: "startDate" })
  startDate!: Date;

  @Field(() => GraphQLISODateTime, { name: "endDate" })
  endDate!: Date;

  @Field(() => Boolean, { name: "isActive", description: "Destacada en catálogo web (RF-10.6, SC-03)" })
  isActive!: boolean;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PromotionLine")
export class PromotionLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "promotionId" })
  promotionId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => DecimalScalar, { name: "promotionalPriceUsd" })
  promotionalPriceUsd!: string;

  @Field(() => DecimalScalar, { name: "discountPercentage", nullable: true })
  discountPercentage?: string | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("Sale")
export class Sale {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7 generado por el cliente; también es la clave de idempotencia" })
  publicId!: string;

  @Field(() => String, { name: "orderNumber" })
  orderNumber!: string;

  @Field(() => BigIntScalar, { name: "customerId" })
  customerId!: bigint;

  @Field(() => BigIntScalar, { name: "sellerId", nullable: true, description: "Vendedor en mostrador o piso" })
  sellerId?: bigint | null;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true, description: "Si es venta presencial de mostrador" })
  posSessionId?: bigint | null;

  @Field(() => SalesChannel, { name: "channel" })
  channel!: SalesChannel;

  @Field(() => SaleStatus, { name: "status" })
  status!: SaleStatus;

  @Field(() => Boolean, { name: "isCreditSale" })
  isCreditSale!: boolean;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint | null;

  @Field(() => BigIntScalar, { name: "currencyId" })
  currencyId!: bigint;

  @Field(() => BigIntScalar, { name: "rateId" })
  rateId!: bigint;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true, description: "v2.4: lista con la que se calcularon los precios; nula = precio base" })
  priceListId?: bigint | null;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", description: "Tasa BCV congelada al confirmar operación (RN-04)" })
  exchangeRateVes!: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { name: "discountUsd" })
  discountUsd!: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", description: "v2.8: suma de SaleLine.tax_amount_usd" })
  taxTotalUsd!: string;

  @Field(() => DecimalScalar, { name: "taxTotalVes", description: "v2.8: suma de SaleLine.tax_amount_ves" })
  taxTotalVes!: string;

  @Field(() => DecimalScalar, { name: "totalUsd", description: "subtotal_usd - discount_usd + tax_total_usd" })
  totalUsd!: string;

  @Field(() => DecimalScalar, { name: "totalVes", description: "Suma de subtotal_ves + tax_amount_ves de las líneas" })
  totalVes!: string;

  @Field(() => DecimalScalar, { name: "balanceDueUsd", description: "Saldo pendiente en órdenes a crédito (RF-07.2)" })
  balanceDueUsd!: string;

  @Field(() => GraphQLISODateTime, { name: "validUntil", nullable: true, description: "Fecha límite si está en estado QUOTATION" })
  validUntil?: Date | null;

  @Field(() => BigIntScalar, { name: "creditOverrideBy", nullable: true })
  creditOverrideBy?: bigint | null;

  @Field(() => String, { name: "creditOverrideReason", nullable: true })
  creditOverrideReason?: string | null;

  @Field(() => BigIntScalar, { name: "cancelledBy", nullable: true, description: "Supervisor que autoriza la anulación (RN-22)" })
  cancelledBy?: bigint | null;

  @Field(() => String, { name: "cancelReason", nullable: true, description: "Motivo obligatorio de anulación o cancelación (RN-22, RN-23)" })
  cancelReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "cancelledAt", nullable: true })
  cancelledAt?: Date | null;

  @Field(() => DeliveryType, { name: "deliveryType" })
  deliveryType!: DeliveryType;

  @Field(() => FulfillmentStatus, { name: "fulfillmentStatus" })
  fulfillmentStatus!: FulfillmentStatus;

  @Field(() => String, { name: "deliveryAddress", nullable: true, description: "Obligatorio si delivery_type = DELIVERY (GC-05)" })
  deliveryAddress?: string | null;

  @Field(() => String, { name: "authorizedReceiver", nullable: true, description: "Receptor autorizado (GC-05)" })
  authorizedReceiver?: string | null;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date | null;

  @Field(() => BigIntScalar, { name: "sentBy", nullable: true })
  sentBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "deliveredAt", nullable: true, description: "Fecha de recepción del cliente; inicia cálculo de vencimiento (GC-07)" })
  deliveredAt?: Date | null;

  @Field(() => BigIntScalar, { name: "deliveredBy", nullable: true })
  deliveredBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "dueDate", nullable: true, description: "Fecha de vencimiento del crédito" })
  dueDate?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "confirmedAt", nullable: true })
  confirmedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("SaleLine")
export class SaleLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "saleId" })
  saleId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "promotionLineId", nullable: true })
  promotionLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "priceListRuleId", nullable: true, description: "v2.4: regla de lista aplicada; nula si se usó el % general de la lista o el precio base" })
  priceListRuleId?: bigint | null;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd", description: "Precio unitario USD congelado" })
  unitPriceUsd!: string;

  @Field(() => DecimalScalar, { name: "unitPriceVes", description: "Precio unitario VES congelado" })
  unitPriceVes!: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { name: "subtotalVes" })
  subtotalVes!: string;

  @Field(() => BigIntScalar, { name: "taxId", nullable: true, description: "v2.8: impuesto del producto al cotizar; nulo = exento" })
  taxId?: bigint | null;

  @Field(() => DecimalScalar, { name: "taxPct", description: "v2.8: porcentaje congelado al cotizar" })
  taxPct!: string;

  @Field(() => DecimalScalar, { name: "taxAmountUsd", description: "v2.8: subtotal_usd × tax_pct / 100, 2 decimales ROUND_HALF_UP" })
  taxAmountUsd!: string;

  @Field(() => DecimalScalar, { name: "taxAmountVes", description: "v2.8: tax_amount_usd × tasa de la venta" })
  taxAmountVes!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("Invoice")
export class Invoice {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => InvoiceType, { name: "type", description: "FC (Comprobante Orden), NC (Nota de Crédito RN-13), ND" })
  type!: InvoiceType;

  @Field(() => String, { name: "documentNumber" })
  documentNumber!: string;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true, description: "Referencia al documento original en NC/ND" })
  parentId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint | null;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint | null;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true, description: "Vínculo en NC por devolución (RF-10.3)" })
  warrantyClaimId?: bigint | null;

  @Field(() => BigIntScalar, { name: "partnerId" })
  partnerId!: bigint;

  @Field(() => GraphQLISODateTime, { name: "issueDate" })
  issueDate!: Date;

  @Field(() => BigIntScalar, { name: "rateId" })
  rateId!: bigint;

  @Field(() => DecimalScalar, { name: "rate", description: "Conserva la tasa de la venta original en NC (RN-13)" })
  rate!: string;

  @Field(() => DecimalScalar, { name: "totalUsd" })
  totalUsd!: string;

  @Field(() => DecimalScalar, { name: "totalVes" })
  totalVes!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("InvoiceLine")
export class InvoiceLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "invoiceId" })
  invoiceId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "taxId", nullable: true })
  taxId?: bigint | null;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd" })
  unitPriceUsd!: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { name: "taxAmountUsd" })
  taxAmountUsd!: string;

  @Field(() => DecimalScalar, { name: "totalUsd" })
  totalUsd!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("Payment")
export class Payment {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7 generado por el cliente; clave de idempotencia" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "partnerId" })
  partnerId!: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId" })
  paymentMethodId!: bigint;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true, description: "Caja donde se cobró o concilió" })
  posSessionId?: bigint | null;

  @Field(() => BigIntScalar, { name: "currencyId", description: "Moneda real en que se efectuó el pago" })
  currencyId!: bigint;

  @Field(() => BigIntScalar, { name: "rateId" })
  rateId!: bigint;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", description: "Tasa oficial de la fecha del pago (AF-03)" })
  exchangeRateVes!: string;

  @Field(() => DecimalScalar, { name: "amountOriginal", description: "Monto en la moneda pagada" })
  amountOriginal!: string;

  @Field(() => DecimalScalar, { name: "amountUsdEquivalent", description: "Equivalente exacto en USD para imputar a orden" })
  amountUsdEquivalent!: string;

  @Field(() => String, { name: "referenceNumber", nullable: true, description: "Obligatorio en pagos electrónicos (RN-06)" })
  referenceNumber?: string | null;

  @Field(() => String, { name: "description", nullable: true, description: "Descripción reportada por el cliente (RF-07.3)" })
  description?: string | null;

  @Field(() => String, { name: "receiptImageUrl", nullable: true, description: "Comprobante adjunto (RF-05.2, AF-04)" })
  receiptImageUrl?: string | null;

  @Field(() => GraphQLJSON, { name: "aiExtraction", nullable: true, description: "Monto, fecha y referencia leídos por el asistente, con su certeza (RF-12.3)" })
  aiExtraction?: unknown | null;

  @Field(() => PaymentStatus, { name: "status" })
  status!: PaymentStatus;

  @Field(() => GraphQLISODateTime, { name: "paymentDate" })
  paymentDate!: Date;

  @Field(() => BigIntScalar, { name: "reportedBy", nullable: true })
  reportedBy?: bigint | null;

  @Field(() => BigIntScalar, { name: "verifiedBy", nullable: true, description: "Responsable que verifica el ingreso (AF-03)" })
  verifiedBy?: bigint | null;

  @Field(() => String, { name: "rejectionReason", nullable: true })
  rejectionReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "verifiedAt", nullable: true })
  verifiedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("PaymentPartial")
export class PaymentPartial {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "paymentId" })
  paymentId!: bigint;

  @Field(() => BigIntScalar, { name: "saleId", description: "Orden de venta a la que se imputa el pago (RF-07.4)" })
  saleId!: bigint;

  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint | null;

  @Field(() => DecimalScalar, { name: "amountAppliedUsd" })
  amountAppliedUsd!: string;

  @Field(() => GraphQLISODateTime, { name: "appliedAt" })
  appliedAt!: Date;
}

@ObjectType("POS")
export class POS {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code", description: "CAJA-01, CAJA-02" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => Boolean, { name: "isActive" })
  isActive!: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("POSSession")
export class POSSession {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "posId" })
  posId!: bigint;

  @Field(() => BigIntScalar, { name: "cashierId" })
  cashierId!: bigint;

  @Field(() => POSSessionStatus, { name: "status" })
  status!: POSSessionStatus;

  @Field(() => GraphQLISODateTime, { name: "openedAt" })
  openedAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "closedAt", nullable: true })
  closedAt?: Date | null;

  @Field(() => BigIntScalar, { name: "differenceAuthorizedBy", nullable: true })
  differenceAuthorizedBy?: bigint | null;

  @Field(() => String, { name: "differenceAuthorizationReason", nullable: true })
  differenceAuthorizationReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("POSSessionLine")
export class POSSessionLine {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "posSessionId" })
  posSessionId!: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId" })
  paymentMethodId!: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", description: "USD y VES separados estrictamente (RN-20)" })
  currencyId!: bigint;

  @Field(() => DecimalScalar, { name: "expectedAmount", description: "Monto cobrado según sistema" })
  expectedAmount!: string;

  @Field(() => DecimalScalar, { name: "countedAmount", description: "Monto físico declarado por el cajero" })
  countedAmount!: string;

  @Field(() => DecimalScalar, { name: "differenceAmount", description: "counted_amount - expected_amount" })
  differenceAmount!: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("WarrantyClaim")
export class WarrantyClaim {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "claimNumber" })
  claimNumber!: string;

  @Field(() => BigIntScalar, { name: "saleId", description: "Vínculo obligatorio a la venta original (RN-11)" })
  saleId!: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId" })
  saleLineId!: bigint;

  @Field(() => BigIntScalar, { name: "customerId" })
  customerId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => DecimalScalar, { name: "claimedQty", description: "No mayor a la cantidad comprada (RN-11)" })
  claimedQty!: string;

  @Field(() => WarrantyStatus, { name: "status" })
  status!: WarrantyStatus;

  @Field(() => String, { name: "customerDeclaredReason", description: "Motivo declarado por el cliente al abrir el reclamo" })
  customerDeclaredReason!: string;

  @Field(() => GraphQLJSON, { name: "evidenceUrls", nullable: true, description: "Fotos/evidencias subidas por el cliente (SC-01)" })
  evidenceUrls?: unknown | null;

  @Field(() => String, { name: "verifiedTechnicalCause", nullable: true, description: "Causa comprobada por el encargado de postventa (RN-12)" })
  verifiedTechnicalCause?: string | null;

  @Field(() => String, { name: "resolutionType", nullable: true, description: "CREDIT_NOTE, REPLACEMENT, REJECTED" })
  resolutionType?: string | null;

  @Field(() => String, { name: "resolutionNotes", nullable: true, description: "Fundamento de la decisión visible al cliente (SC-02)" })
  resolutionNotes?: string | null;

  @Field(() => BigIntScalar, { name: "evaluatedBy", nullable: true })
  evaluatedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "updatedAt" })
  updatedAt!: Date;
}

@ObjectType("ProcedureDocument")
export class ProcedureDocument {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => String, { name: "code" })
  code!: string;

  @Field(() => String, { name: "title" })
  title!: string;

  @Field(() => String, { name: "docType", description: "OPERATIONAL_PROCEDURE, TECHNICAL_CASE, TRAINING_MATERIAL" })
  docType!: string;

  @Field(() => String, { name: "contentMarkdown" })
  contentMarkdown!: string;

  @Field(() => String, { name: "version" })
  version!: string;

  @Field(() => BigIntScalar, { name: "replacesDocumentId", nullable: true, description: "Historial de versiones (TH-02)" })
  replacesDocumentId?: bigint | null;

  @Field(() => Boolean, { name: "isCurrent" })
  isCurrent!: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy" })
  publishedBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "publishedAt" })
  publishedAt!: Date;
}

@ObjectType("ProcedureRoleAccess")
export class ProcedureRoleAccess {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "procedureDocumentId" })
  procedureDocumentId!: bigint;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt" })
  createdAt!: Date;
}

@ObjectType("SupervisedPractice")
export class SupervisedPractice {
  @Field(() => BigIntScalar, { name: "id" })
  id!: bigint;

  @Field(() => String, { name: "publicId", description: "UUIDv7" })
  publicId!: string;

  @Field(() => BigIntScalar, { name: "traineeUserId", description: "Personal en formación" })
  traineeUserId!: bigint;

  @Field(() => BigIntScalar, { name: "supervisorUserId", description: "Supervisor evaluador" })
  supervisorUserId!: bigint;

  @Field(() => BigIntScalar, { name: "procedureDocumentId" })
  procedureDocumentId!: bigint;

  @Field(() => String, { name: "result", description: "APPROVED, NEEDS_REINFORCEMENT" })
  result!: string;

  @Field(() => String, { name: "observations", nullable: true })
  observations?: string | null;

  @Field(() => GraphQLISODateTime, { name: "practicedAt" })
  practicedAt!: Date;
}
