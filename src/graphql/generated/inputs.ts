// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Field, GraphQLISODateTime, InputType, Int } from '@nestjs/graphql';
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

@InputType("UserCreateInput")
export class UserCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true, description: "Vinculado si es un cliente/taller con acceso web/móvil" })
  partnerId?: bigint | null;

  @Field(() => String, { name: "username" })
  username!: string;

  @Field(() => String, { name: "email" })
  email!: string;

  @Field(() => String, { name: "fullName" })
  fullName!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("UserUpdateInput")
export class UserUpdateInput {
  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint | null;

  @Field(() => String, { name: "username", nullable: true })
  username?: string;

  @Field(() => String, { name: "email", nullable: true })
  email?: string;

  @Field(() => String, { name: "fullName", nullable: true })
  fullName?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("UserWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class UserWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => String, { name: "username", nullable: true })
  username?: string;

  @Field(() => String, { name: "email", nullable: true })
  email?: string;

  @Field(() => String, { name: "fullName", nullable: true })
  fullName?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("RoleCreateInput")
export class RoleCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code", description: "Ej: VENDEDOR, CAJERO, ALMACENISTA, CATALOGO, GERENTE" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("RoleUpdateInput")
export class RoleUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("RoleWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class RoleWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PermissionCreateInput")
export class PermissionCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code", description: "Ej: purchase.approve, stock.adjust, credit.override" })
  code!: string;

  @Field(() => String, { name: "module" })
  module!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;
}

@InputType("PermissionUpdateInput")
export class PermissionUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "module", nullable: true })
  module?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;
}

@InputType("PermissionWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PermissionWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "module", nullable: true })
  module?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("RolePermissionCreateInput")
export class RolePermissionCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;

  @Field(() => BigIntScalar, { name: "permissionId" })
  permissionId!: bigint;
}

@InputType("RolePermissionUpdateInput")
export class RolePermissionUpdateInput {
  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;

  @Field(() => BigIntScalar, { name: "permissionId", nullable: true })
  permissionId?: bigint;
}

@InputType("RolePermissionWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class RolePermissionWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;

  @Field(() => BigIntScalar, { name: "permissionId", nullable: true })
  permissionId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("UserRoleCreateInput")
export class UserRoleCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId" })
  userId!: bigint;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;

  @Field(() => BigIntScalar, { name: "assignedBy", nullable: true })
  assignedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "assignedAt", nullable: true })
  assignedAt?: Date;
}

@InputType("UserRoleUpdateInput")
export class UserRoleUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;

  @Field(() => BigIntScalar, { name: "assignedBy", nullable: true })
  assignedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "assignedAt", nullable: true })
  assignedAt?: Date;
}

@InputType("UserRoleWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class UserRoleWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;

  @Field(() => BigIntScalar, { name: "assignedBy", nullable: true })
  assignedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "assignedAt", nullable: true })
  assignedAt?: Date;
}

@InputType("SystemParameterCreateInput")
export class SystemParameterCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("SystemParameterUpdateInput")
export class SystemParameterUpdateInput {
  @Field(() => String, { name: "paramKey", nullable: true })
  paramKey?: string;

  @Field(() => String, { name: "paramValue", nullable: true })
  paramValue?: string;

  @Field(() => String, { name: "dataType", nullable: true })
  dataType?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => BigIntScalar, { name: "updatedBy", nullable: true })
  updatedBy?: bigint | null;
}

@InputType("SystemParameterWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class SystemParameterWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "paramKey", nullable: true })
  paramKey?: string;

  @Field(() => String, { name: "paramValue", nullable: true })
  paramValue?: string;

  @Field(() => String, { name: "dataType", nullable: true })
  dataType?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string;

  @Field(() => BigIntScalar, { name: "updatedBy", nullable: true })
  updatedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("AuditLogCreateInput")
export class AuditLogCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true, description: "Nulo solo en tareas automáticas del sistema" })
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

  @Field(() => String, { name: "reason", nullable: true, description: "Motivo exigido en anulaciones, ajustes y aprobaciones (RN-18)" })
  reason?: string | null;

  @Field(() => String, { name: "traceId", description: "Identificador de traza de la solicitud" })
  traceId!: string;
}

@InputType("AuditLogUpdateInput")
export class AuditLogUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint | null;

  @Field(() => String, { name: "action", nullable: true })
  action?: string;

  @Field(() => String, { name: "entityName", nullable: true })
  entityName?: string;

  @Field(() => String, { name: "entityPublicId", nullable: true })
  entityPublicId?: string;

  @Field(() => GraphQLJSON, { name: "oldValues", nullable: true })
  oldValues?: unknown | null;

  @Field(() => GraphQLJSON, { name: "newValues", nullable: true })
  newValues?: unknown | null;

  @Field(() => String, { name: "reason", nullable: true })
  reason?: string | null;

  @Field(() => String, { name: "traceId", nullable: true })
  traceId?: string;
}

@InputType("AuditLogWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class AuditLogWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => String, { name: "action", nullable: true })
  action?: string;

  @Field(() => String, { name: "entityName", nullable: true })
  entityName?: string;

  @Field(() => String, { name: "entityPublicId", nullable: true })
  entityPublicId?: string;

  @Field(() => String, { name: "reason", nullable: true })
  reason?: string;

  @Field(() => String, { name: "traceId", nullable: true })
  traceId?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("ImportBatchCreateInput")
export class ImportBatchCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "importType", description: "PRODUCTS, CARS, COMPATIBILITIES, PARTNERS, PRICES, INITIAL_STOCK" })
  importType!: string;

  @Field(() => String, { name: "fileUrl", description: "Archivo CSV en Cloudflare R2" })
  fileUrl!: string;

  @Field(() => ImportStatus, { name: "status", nullable: true })
  status?: ImportStatus;

  @Field(() => Int, { name: "totalRows", nullable: true })
  totalRows?: number;

  @Field(() => Int, { name: "errorRows", nullable: true })
  errorRows?: number;

  @Field(() => GraphQLJSON, { name: "errorReport", nullable: true, description: "Errores por fila y campo" })
  errorReport?: unknown | null;

  @Field(() => BigIntScalar, { name: "uploadedBy" })
  uploadedBy!: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "importedAt", nullable: true })
  importedAt?: Date | null;
}

@InputType("ImportBatchUpdateInput")
export class ImportBatchUpdateInput {
  @Field(() => String, { name: "importType", nullable: true })
  importType?: string;

  @Field(() => String, { name: "fileUrl", nullable: true })
  fileUrl?: string;

  @Field(() => ImportStatus, { name: "status", nullable: true })
  status?: ImportStatus;

  @Field(() => Int, { name: "totalRows", nullable: true })
  totalRows?: number;

  @Field(() => Int, { name: "errorRows", nullable: true })
  errorRows?: number;

  @Field(() => GraphQLJSON, { name: "errorReport", nullable: true })
  errorReport?: unknown | null;

  @Field(() => BigIntScalar, { name: "uploadedBy", nullable: true })
  uploadedBy?: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "importedAt", nullable: true })
  importedAt?: Date | null;
}

@InputType("ImportBatchWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ImportBatchWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "importType", nullable: true })
  importType?: string;

  @Field(() => String, { name: "fileUrl", nullable: true })
  fileUrl?: string;

  @Field(() => ImportStatus, { name: "status", nullable: true })
  status?: ImportStatus;

  @Field(() => Int, { name: "totalRows", nullable: true })
  totalRows?: number;

  @Field(() => Int, { name: "errorRows", nullable: true })
  errorRows?: number;

  @Field(() => BigIntScalar, { name: "uploadedBy", nullable: true })
  uploadedBy?: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "importedAt", nullable: true })
  importedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("UserDeviceCreateInput")
export class UserDeviceCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isActive", nullable: true, description: "false si FCM informa token inválido" })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "lastActiveAt", nullable: true })
  lastActiveAt?: Date;
}

@InputType("UserDeviceUpdateInput")
export class UserDeviceUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => String, { name: "fcmToken", nullable: true })
  fcmToken?: string;

  @Field(() => String, { name: "deviceId", nullable: true })
  deviceId?: string;

  @Field(() => DevicePlatform, { name: "platform", nullable: true })
  platform?: DevicePlatform;

  @Field(() => String, { name: "appVersion", nullable: true })
  appVersion?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "lastActiveAt", nullable: true })
  lastActiveAt?: Date;
}

@InputType("UserDeviceWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class UserDeviceWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => String, { name: "fcmToken", nullable: true })
  fcmToken?: string;

  @Field(() => String, { name: "deviceId", nullable: true })
  deviceId?: string;

  @Field(() => DevicePlatform, { name: "platform", nullable: true })
  platform?: DevicePlatform;

  @Field(() => String, { name: "appVersion", nullable: true })
  appVersion?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "lastActiveAt", nullable: true })
  lastActiveAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("NotificationLogCreateInput")
export class NotificationLogCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isRead", nullable: true })
  isRead?: boolean;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "readAt", nullable: true })
  readAt?: Date | null;
}

@InputType("NotificationLogUpdateInput")
export class NotificationLogUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => NotificationType, { name: "notificationType", nullable: true })
  notificationType?: NotificationType;

  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "body", nullable: true })
  body?: string;

  @Field(() => String, { name: "referenceEntity", nullable: true })
  referenceEntity?: string | null;

  @Field(() => String, { name: "referenceId", nullable: true })
  referenceId?: string | null;

  @Field(() => GraphQLJSON, { name: "dataPayload", nullable: true })
  dataPayload?: unknown | null;

  @Field(() => Boolean, { name: "isRead", nullable: true })
  isRead?: boolean;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "readAt", nullable: true })
  readAt?: Date | null;
}

@InputType("NotificationLogWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class NotificationLogWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => NotificationType, { name: "notificationType", nullable: true })
  notificationType?: NotificationType;

  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "body", nullable: true })
  body?: string;

  @Field(() => String, { name: "referenceEntity", nullable: true })
  referenceEntity?: string;

  @Field(() => String, { name: "referenceId", nullable: true })
  referenceId?: string;

  @Field(() => Boolean, { name: "isRead", nullable: true })
  isRead?: boolean;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "readAt", nullable: true })
  readAt?: Date;
}

@InputType("SyncQueueLogCreateInput")
export class SyncQueueLogCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7 generado en el dispositivo móvil offline" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId" })
  userId!: bigint;

  @Field(() => String, { name: "deviceId" })
  deviceId!: string;

  @Field(() => String, { name: "operationType", description: "RECEIPT, INVENTORY_COUNT, QUICK_ORDER" })
  operationType!: string;

  @Field(() => GraphQLJSON, { name: "payload" })
  payload!: unknown;

  @Field(() => SyncOperationStatus, { name: "status", nullable: true })
  status?: SyncOperationStatus;

  @Field(() => String, { name: "conflictReason", nullable: true })
  conflictReason?: string | null;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdOfflineAt" })
  createdOfflineAt!: Date;

  @Field(() => GraphQLISODateTime, { name: "syncedAt", nullable: true })
  syncedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;
}

@InputType("SyncQueueLogUpdateInput")
export class SyncQueueLogUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => String, { name: "deviceId", nullable: true })
  deviceId?: string;

  @Field(() => String, { name: "operationType", nullable: true })
  operationType?: string;

  @Field(() => GraphQLJSON, { name: "payload", nullable: true })
  payload?: unknown;

  @Field(() => SyncOperationStatus, { name: "status", nullable: true })
  status?: SyncOperationStatus;

  @Field(() => String, { name: "conflictReason", nullable: true })
  conflictReason?: string | null;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "createdOfflineAt", nullable: true })
  createdOfflineAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "syncedAt", nullable: true })
  syncedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;
}

@InputType("SyncQueueLogWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class SyncQueueLogWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => String, { name: "deviceId", nullable: true })
  deviceId?: string;

  @Field(() => String, { name: "operationType", nullable: true })
  operationType?: string;

  @Field(() => SyncOperationStatus, { name: "status", nullable: true })
  status?: SyncOperationStatus;

  @Field(() => String, { name: "conflictReason", nullable: true })
  conflictReason?: string;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdOfflineAt", nullable: true })
  createdOfflineAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "syncedAt", nullable: true })
  syncedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("CurrencyCreateInput")
export class CurrencyCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code", description: "USD (Principal), VES" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "symbol" })
  symbol!: string;

  @Field(() => Boolean, { name: "isBase", nullable: true, description: "true para USD según RN-05" })
  isBase?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CurrencyUpdateInput")
export class CurrencyUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "symbol", nullable: true })
  symbol?: string;

  @Field(() => Boolean, { name: "isBase", nullable: true })
  isBase?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CurrencyWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class CurrencyWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "symbol", nullable: true })
  symbol?: string;

  @Field(() => Boolean, { name: "isBase", nullable: true })
  isBase?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("RateCreateInput")
export class RateCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("RateUpdateInput")
export class RateUpdateInput {
  @Field(() => BigIntScalar, { name: "fromCurrencyId", nullable: true })
  fromCurrencyId?: bigint;

  @Field(() => BigIntScalar, { name: "toCurrencyId", nullable: true })
  toCurrencyId?: bigint;

  @Field(() => DecimalScalar, { name: "rateValue", nullable: true })
  rateValue?: string;

  @Field(() => GraphQLISODateTime, { name: "effectiveDate", nullable: true })
  effectiveDate?: Date;

  @Field(() => BigIntScalar, { name: "registeredBy", nullable: true })
  registeredBy?: bigint;
}

@InputType("RateWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class RateWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "fromCurrencyId", nullable: true })
  fromCurrencyId?: bigint;

  @Field(() => BigIntScalar, { name: "toCurrencyId", nullable: true })
  toCurrencyId?: bigint;

  @Field(() => DecimalScalar, { name: "rateValue", nullable: true })
  rateValue?: string;

  @Field(() => GraphQLISODateTime, { name: "effectiveDate", nullable: true })
  effectiveDate?: Date;

  @Field(() => BigIntScalar, { name: "registeredBy", nullable: true })
  registeredBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("PaymentTermCreateInput")
export class PaymentTermCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "name", description: "Ej: Contado, Crédito 7 días, Crédito 15 días" })
  name!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PaymentTermUpdateInput")
export class PaymentTermUpdateInput {
  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PaymentTermWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PaymentTermWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PaymentTermLineCreateInput")
export class PaymentTermLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "termId" })
  termId!: bigint;

  @Field(() => DecimalScalar, { name: "percent" })
  percent!: string;

  @Field(() => Int, { name: "daysDue" })
  daysDue!: number;
}

@InputType("PaymentTermLineUpdateInput")
export class PaymentTermLineUpdateInput {
  @Field(() => BigIntScalar, { name: "termId", nullable: true })
  termId?: bigint;

  @Field(() => DecimalScalar, { name: "percent", nullable: true })
  percent?: string;

  @Field(() => Int, { name: "daysDue", nullable: true })
  daysDue?: number;
}

@InputType("PaymentTermLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PaymentTermLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "termId", nullable: true })
  termId?: bigint;

  @Field(() => DecimalScalar, { name: "percent", nullable: true })
  percent?: string;

  @Field(() => Int, { name: "daysDue", nullable: true })
  daysDue?: number;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("PaymentMethodCreateInput")
export class PaymentMethodCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "currencyId", description: "Moneda nativa del medio (USD o VES) para RN-20" })
  currencyId!: bigint;

  @Field(() => String, { name: "code", description: "CASH_USD, CASH_VES, ZELLE, PAGO_MOVIL, TRANSFER_VES, POS_CARD" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "requiresReference", nullable: true, description: "true para pagos electrónicos según RN-06" })
  requiresReference?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PaymentMethodUpdateInput")
export class PaymentMethodUpdateInput {
  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "requiresReference", nullable: true })
  requiresReference?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PaymentMethodWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PaymentMethodWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "requiresReference", nullable: true })
  requiresReference?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("TaxCreateInput")
export class TaxCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => DecimalScalar, { name: "percentage" })
  percentage!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("TaxUpdateInput")
export class TaxUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => DecimalScalar, { name: "percentage", nullable: true })
  percentage?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("TaxWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class TaxWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => DecimalScalar, { name: "percentage", nullable: true })
  percentage?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PartnerCreateInput")
export class PartnerCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "taxId", description: "RIF o Cédula" })
  taxId!: string;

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

  @Field(() => DecimalScalar, { name: "creditLimitUsd", nullable: true })
  creditLimitUsd?: string;

  @Field(() => DecimalScalar, { name: "currentBalanceUsd", nullable: true, description: "Saldo deudor acumulado" })
  currentBalanceUsd?: string;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint | null;

  @Field(() => Int, { name: "supplierLeadTimeDays", nullable: true })
  supplierLeadTimeDays?: number | null;

  @Field(() => String, { name: "supplierConditions", nullable: true })
  supplierConditions?: string | null;

  @Field(() => Boolean, { name: "acceptsMarketingContact", nullable: true })
  acceptsMarketingContact?: boolean;

  @Field(() => GraphQLISODateTime, { name: "marketingConsentUpdatedAt", nullable: true })
  marketingConsentUpdatedAt?: Date | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PartnerUpdateInput")
export class PartnerUpdateInput {
  @Field(() => String, { name: "taxId", nullable: true })
  taxId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => PartnerType, { name: "partnerType", nullable: true })
  partnerType?: PartnerType;

  @Field(() => CustomerCategory, { name: "customerCategory", nullable: true })
  customerCategory?: CustomerCategory | null;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true })
  priceListId?: bigint | null;

  @Field(() => String, { name: "email", nullable: true })
  email?: string | null;

  @Field(() => String, { name: "phone", nullable: true })
  phone?: string | null;

  @Field(() => String, { name: "address", nullable: true })
  address?: string | null;

  @Field(() => DecimalScalar, { name: "creditLimitUsd", nullable: true })
  creditLimitUsd?: string;

  @Field(() => DecimalScalar, { name: "currentBalanceUsd", nullable: true })
  currentBalanceUsd?: string;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint | null;

  @Field(() => Int, { name: "supplierLeadTimeDays", nullable: true })
  supplierLeadTimeDays?: number | null;

  @Field(() => String, { name: "supplierConditions", nullable: true })
  supplierConditions?: string | null;

  @Field(() => Boolean, { name: "acceptsMarketingContact", nullable: true })
  acceptsMarketingContact?: boolean;

  @Field(() => GraphQLISODateTime, { name: "marketingConsentUpdatedAt", nullable: true })
  marketingConsentUpdatedAt?: Date | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("PartnerWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PartnerWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "taxId", nullable: true })
  taxId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => PartnerType, { name: "partnerType", nullable: true })
  partnerType?: PartnerType;

  @Field(() => CustomerCategory, { name: "customerCategory", nullable: true })
  customerCategory?: CustomerCategory;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true })
  priceListId?: bigint;

  @Field(() => String, { name: "email", nullable: true })
  email?: string;

  @Field(() => String, { name: "phone", nullable: true })
  phone?: string;

  @Field(() => String, { name: "address", nullable: true })
  address?: string;

  @Field(() => DecimalScalar, { name: "creditLimitUsd", nullable: true })
  creditLimitUsd?: string;

  @Field(() => DecimalScalar, { name: "currentBalanceUsd", nullable: true })
  currentBalanceUsd?: string;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint;

  @Field(() => Int, { name: "supplierLeadTimeDays", nullable: true })
  supplierLeadTimeDays?: number;

  @Field(() => String, { name: "supplierConditions", nullable: true })
  supplierConditions?: string;

  @Field(() => Boolean, { name: "acceptsMarketingContact", nullable: true })
  acceptsMarketingContact?: boolean;

  @Field(() => GraphQLISODateTime, { name: "marketingConsentUpdatedAt", nullable: true })
  marketingConsentUpdatedAt?: Date;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("CarBrandCreateInput")
export class CarBrandCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "name", description: "Ej: Toyota, Chevrolet, Ford, Mazda" })
  name!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarBrandUpdateInput")
export class CarBrandUpdateInput {
  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarBrandWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class CarBrandWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("CarModelCreateInput")
export class CarModelCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "carBrandId" })
  carBrandId!: bigint;

  @Field(() => String, { name: "name", description: "Ej: Corolla, Aveo, Fiesta" })
  name!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarModelUpdateInput")
export class CarModelUpdateInput {
  @Field(() => BigIntScalar, { name: "carBrandId", nullable: true })
  carBrandId?: bigint;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarModelWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class CarModelWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "carBrandId", nullable: true })
  carBrandId?: bigint;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("EngineCreateInput")
export class EngineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => EngineFuelType, { name: "fuelType", nullable: true })
  fuelType?: EngineFuelType;

  @Field(() => String, { name: "aspiration", nullable: true, description: "Atmosférico, Turbo" })
  aspiration?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("EngineUpdateInput")
export class EngineUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "manufacturer", nullable: true })
  manufacturer?: string | null;

  @Field(() => DecimalScalar, { name: "displacementL", nullable: true })
  displacementL?: string;

  @Field(() => Int, { name: "cylinders", nullable: true })
  cylinders?: number | null;

  @Field(() => String, { name: "valveTrain", nullable: true })
  valveTrain?: string | null;

  @Field(() => EngineFuelType, { name: "fuelType", nullable: true })
  fuelType?: EngineFuelType;

  @Field(() => String, { name: "aspiration", nullable: true })
  aspiration?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("EngineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class EngineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "manufacturer", nullable: true })
  manufacturer?: string;

  @Field(() => DecimalScalar, { name: "displacementL", nullable: true })
  displacementL?: string;

  @Field(() => Int, { name: "cylinders", nullable: true })
  cylinders?: number;

  @Field(() => String, { name: "valveTrain", nullable: true })
  valveTrain?: string;

  @Field(() => EngineFuelType, { name: "fuelType", nullable: true })
  fuelType?: EngineFuelType;

  @Field(() => String, { name: "aspiration", nullable: true })
  aspiration?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("CarCreateInput")
export class CarCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarUpdateInput")
export class CarUpdateInput {
  @Field(() => BigIntScalar, { name: "carModelId", nullable: true })
  carModelId?: bigint;

  @Field(() => Int, { name: "yearFrom", nullable: true })
  yearFrom?: number;

  @Field(() => Int, { name: "yearTo", nullable: true })
  yearTo?: number | null;

  @Field(() => BigIntScalar, { name: "engineId", nullable: true })
  engineId?: bigint;

  @Field(() => TransmissionType, { name: "transmission", nullable: true })
  transmission?: TransmissionType | null;

  @Field(() => DriveType, { name: "driveType", nullable: true })
  driveType?: DriveType | null;

  @Field(() => String, { name: "versionTrim", nullable: true })
  versionTrim?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("CarWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class CarWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "carModelId", nullable: true })
  carModelId?: bigint;

  @Field(() => Int, { name: "yearFrom", nullable: true })
  yearFrom?: number;

  @Field(() => Int, { name: "yearTo", nullable: true })
  yearTo?: number;

  @Field(() => BigIntScalar, { name: "engineId", nullable: true })
  engineId?: bigint;

  @Field(() => TransmissionType, { name: "transmission", nullable: true })
  transmission?: TransmissionType;

  @Field(() => DriveType, { name: "driveType", nullable: true })
  driveType?: DriveType;

  @Field(() => String, { name: "versionTrim", nullable: true })
  versionTrim?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("ClientCarCreateInput")
export class ClientCarCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("ClientCarUpdateInput")
export class ClientCarUpdateInput {
  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => BigIntScalar, { name: "carId", nullable: true })
  carId?: bigint;

  @Field(() => String, { name: "licensePlate", nullable: true })
  licensePlate?: string | null;

  @Field(() => String, { name: "vin", nullable: true })
  vin?: string | null;

  @Field(() => String, { name: "alias", nullable: true })
  alias?: string | null;

  @Field(() => String, { name: "notes", nullable: true })
  notes?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("ClientCarWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ClientCarWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => BigIntScalar, { name: "carId", nullable: true })
  carId?: bigint;

  @Field(() => String, { name: "licensePlate", nullable: true })
  licensePlate?: string;

  @Field(() => String, { name: "vin", nullable: true })
  vin?: string;

  @Field(() => String, { name: "alias", nullable: true })
  alias?: string;

  @Field(() => String, { name: "notes", nullable: true })
  notes?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("CategoryUnitMeasureCreateInput")
export class CategoryUnitMeasureCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "name" })
  name!: string;
}

@InputType("CategoryUnitMeasureUpdateInput")
export class CategoryUnitMeasureUpdateInput {
  @Field(() => String, { name: "name", nullable: true })
  name?: string;
}

@InputType("CategoryUnitMeasureWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class CategoryUnitMeasureWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("UnitMeasureCreateInput")
export class UnitMeasureCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "categoryId" })
  categoryId!: bigint;

  @Field(() => String, { name: "code", description: "UND, PAR, KIT, LT, JGO" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "allowDecimals", nullable: true })
  allowDecimals?: boolean;

  @Field(() => UnitMeasureType, { name: "type" })
  type!: UnitMeasureType;

  @Field(() => DecimalScalar, { name: "equivalent", nullable: true })
  equivalent?: string | null;
}

@InputType("UnitMeasureUpdateInput")
export class UnitMeasureUpdateInput {
  @Field(() => BigIntScalar, { name: "categoryId", nullable: true })
  categoryId?: bigint;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "allowDecimals", nullable: true })
  allowDecimals?: boolean;

  @Field(() => UnitMeasureType, { name: "type", nullable: true })
  type?: UnitMeasureType;

  @Field(() => DecimalScalar, { name: "equivalent", nullable: true })
  equivalent?: string | null;
}

@InputType("UnitMeasureWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class UnitMeasureWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "categoryId", nullable: true })
  categoryId?: bigint;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "allowDecimals", nullable: true })
  allowDecimals?: boolean;

  @Field(() => UnitMeasureType, { name: "type", nullable: true })
  type?: UnitMeasureType;

  @Field(() => DecimalScalar, { name: "equivalent", nullable: true })
  equivalent?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("ManufacturerCreateInput")
export class ManufacturerCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "name", description: "Ej: Denso, Gabriel, Moog, Shell, Philips" })
  name!: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("ManufacturerUpdateInput")
export class ManufacturerUpdateInput {
  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("ManufacturerWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ManufacturerWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("TechnicalSourceCreateInput")
export class TechnicalSourceCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "controlQueriesPassed", nullable: true, description: "Resultado de ControlQueryRun: 90 % de aciertos en los tres primeros (RN-25)" })
  controlQueriesPassed?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true, description: "Responsable que activa la fuente (RN-25)" })
  publishedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "retiredAt", nullable: true, description: "Retiro al ser reemplazada" })
  retiredAt?: Date | null;

  @Field(() => Boolean, { name: "isActive", nullable: true, description: "Se activa solo publicada y con control aprobado (F2)" })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "uploadedBy" })
  uploadedBy!: bigint;
}

@InputType("TechnicalSourceUpdateInput")
export class TechnicalSourceUpdateInput {
  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "sourceType", nullable: true })
  sourceType?: string;

  @Field(() => String, { name: "version", nullable: true })
  version?: string;

  @Field(() => String, { name: "fileUrl", nullable: true })
  fileUrl?: string | null;

  @Field(() => BigIntScalar, { name: "replacesSourceId", nullable: true })
  replacesSourceId?: bigint | null;

  @Field(() => Boolean, { name: "controlQueriesPassed", nullable: true })
  controlQueriesPassed?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true })
  publishedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "retiredAt", nullable: true })
  retiredAt?: Date | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "uploadedBy", nullable: true })
  uploadedBy?: bigint;
}

@InputType("TechnicalSourceWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class TechnicalSourceWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "sourceType", nullable: true })
  sourceType?: string;

  @Field(() => String, { name: "version", nullable: true })
  version?: string;

  @Field(() => String, { name: "fileUrl", nullable: true })
  fileUrl?: string;

  @Field(() => BigIntScalar, { name: "replacesSourceId", nullable: true })
  replacesSourceId?: bigint;

  @Field(() => Boolean, { name: "controlQueriesPassed", nullable: true })
  controlQueriesPassed?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true })
  publishedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "retiredAt", nullable: true })
  retiredAt?: Date;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "uploadedBy", nullable: true })
  uploadedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("KnowledgeChunkCreateInput")
export class KnowledgeChunkCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isActive", nullable: true, description: "false al retirarse la versión de su fuente" })
  isActive?: boolean;
}

@InputType("KnowledgeChunkUpdateInput")
export class KnowledgeChunkUpdateInput {
  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint | null;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint | null;

  @Field(() => Int, { name: "page", nullable: true })
  page?: number | null;

  @Field(() => String, { name: "section", nullable: true })
  section?: string | null;

  @Field(() => String, { name: "content", nullable: true })
  content?: string;

  @Field(() => GraphQLJSON, { name: "metadata", nullable: true })
  metadata?: unknown | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("KnowledgeChunkWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class KnowledgeChunkWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint;

  @Field(() => Int, { name: "page", nullable: true })
  page?: number;

  @Field(() => String, { name: "section", nullable: true })
  section?: string;

  @Field(() => String, { name: "content", nullable: true })
  content?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("ControlQueryCreateInput")
export class ControlQueryCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("ControlQueryUpdateInput")
export class ControlQueryUpdateInput {
  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint;

  @Field(() => String, { name: "question", nullable: true })
  question?: string;

  @Field(() => BigIntScalar, { name: "expectedProductId", nullable: true })
  expectedProductId?: bigint | null;

  @Field(() => String, { name: "expectedReference", nullable: true })
  expectedReference?: string | null;

  @Field(() => BigIntScalar, { name: "categoryId", nullable: true })
  categoryId?: bigint | null;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;
}

@InputType("ControlQueryWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ControlQueryWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint;

  @Field(() => String, { name: "question", nullable: true })
  question?: string;

  @Field(() => BigIntScalar, { name: "expectedProductId", nullable: true })
  expectedProductId?: bigint;

  @Field(() => String, { name: "expectedReference", nullable: true })
  expectedReference?: string;

  @Field(() => BigIntScalar, { name: "categoryId", nullable: true })
  categoryId?: bigint;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("ControlQueryRunCreateInput")
export class ControlQueryRunCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => GraphQLISODateTime, { name: "executedAt", nullable: true })
  executedAt?: Date;
}

@InputType("ControlQueryRunUpdateInput")
export class ControlQueryRunUpdateInput {
  @Field(() => BigIntScalar, { name: "controlQueryId", nullable: true })
  controlQueryId?: bigint;

  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint;

  @Field(() => String, { name: "runBatchId", nullable: true })
  runBatchId?: string;

  @Field(() => String, { name: "embeddingModel", nullable: true })
  embeddingModel?: string;

  @Field(() => Int, { name: "hitRank", nullable: true })
  hitRank?: number | null;

  @Field(() => Boolean, { name: "passed", nullable: true })
  passed?: boolean;

  @Field(() => GraphQLISODateTime, { name: "executedAt", nullable: true })
  executedAt?: Date;
}

@InputType("ControlQueryRunWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ControlQueryRunWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "controlQueryId", nullable: true })
  controlQueryId?: bigint;

  @Field(() => BigIntScalar, { name: "technicalSourceId", nullable: true })
  technicalSourceId?: bigint;

  @Field(() => String, { name: "runBatchId", nullable: true })
  runBatchId?: string;

  @Field(() => String, { name: "embeddingModel", nullable: true })
  embeddingModel?: string;

  @Field(() => Int, { name: "hitRank", nullable: true })
  hitRank?: number;

  @Field(() => Boolean, { name: "passed", nullable: true })
  passed?: boolean;

  @Field(() => GraphQLISODateTime, { name: "executedAt", nullable: true })
  executedAt?: Date;
}

@InputType("AssistantQueryCreateInput")
export class AssistantQueryCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("AssistantQueryUpdateInput")
export class AssistantQueryUpdateInput {
  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint | null;

  @Field(() => SalesChannel, { name: "channel", nullable: true })
  channel?: SalesChannel;

  @Field(() => String, { name: "inputType", nullable: true })
  inputType?: string;

  @Field(() => String, { name: "inputText", nullable: true })
  inputText?: string | null;

  @Field(() => GraphQLJSON, { name: "interpretation", nullable: true })
  interpretation?: unknown | null;

  @Field(() => AssistantQueryStatus, { name: "status", nullable: true })
  status?: AssistantQueryStatus;

  @Field(() => GraphQLJSON, { name: "candidates", nullable: true })
  candidates?: unknown | null;

  @Field(() => BigIntScalar, { name: "chosenProductId", nullable: true })
  chosenProductId?: bigint | null;

  @Field(() => String, { name: "traceId", nullable: true })
  traceId?: string;

  @Field(() => Int, { name: "responseMs", nullable: true })
  responseMs?: number | null;
}

@InputType("AssistantQueryWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class AssistantQueryWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "userId", nullable: true })
  userId?: bigint;

  @Field(() => SalesChannel, { name: "channel", nullable: true })
  channel?: SalesChannel;

  @Field(() => String, { name: "inputType", nullable: true })
  inputType?: string;

  @Field(() => String, { name: "inputText", nullable: true })
  inputText?: string;

  @Field(() => AssistantQueryStatus, { name: "status", nullable: true })
  status?: AssistantQueryStatus;

  @Field(() => BigIntScalar, { name: "chosenProductId", nullable: true })
  chosenProductId?: bigint;

  @Field(() => String, { name: "traceId", nullable: true })
  traceId?: string;

  @Field(() => Int, { name: "responseMs", nullable: true })
  responseMs?: number;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("WarehouseCreateInput")
export class WarehouseCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "address", nullable: true })
  address?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("WarehouseUpdateInput")
export class WarehouseUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "address", nullable: true })
  address?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("WarehouseWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class WarehouseWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "address", nullable: true })
  address?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("StockLocationCreateInput")
export class StockLocationCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isSellable", nullable: true, description: "false para ubicaciones de custodia o dañados (RF-03.5)" })
  isSellable?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("StockLocationUpdateInput")
export class StockLocationUpdateInput {
  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint | null;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => StockLocationType, { name: "locationType", nullable: true })
  locationType?: StockLocationType;

  @Field(() => Boolean, { name: "isSellable", nullable: true })
  isSellable?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("StockLocationWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockLocationWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => StockLocationType, { name: "locationType", nullable: true })
  locationType?: StockLocationType;

  @Field(() => Boolean, { name: "isSellable", nullable: true })
  isSellable?: boolean;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("LotCreateInput")
export class LotCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => String, { name: "lotNumber" })
  lotNumber!: string;

  @Field(() => GraphQLISODateTime, { name: "expirationDate", nullable: true })
  expirationDate?: Date | null;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;
}

@InputType("LotUpdateInput")
export class LotUpdateInput {
  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => String, { name: "lotNumber", nullable: true })
  lotNumber?: string;

  @Field(() => GraphQLISODateTime, { name: "expirationDate", nullable: true })
  expirationDate?: Date | null;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;
}

@InputType("LotWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class LotWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => String, { name: "lotNumber", nullable: true })
  lotNumber?: string;

  @Field(() => GraphQLISODateTime, { name: "expirationDate", nullable: true })
  expirationDate?: Date;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockQuantCreateInput")
export class StockQuantCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "locationId" })
  locationId!: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => ItemCondition, { name: "condition", nullable: true })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qtyOnHand", nullable: true })
  qtyOnHand?: string;

  @Field(() => DecimalScalar, { name: "qtyReserved", nullable: true })
  qtyReserved?: string;
}

@InputType("StockQuantUpdateInput")
export class StockQuantUpdateInput {
  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => ItemCondition, { name: "condition", nullable: true })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qtyOnHand", nullable: true })
  qtyOnHand?: string;

  @Field(() => DecimalScalar, { name: "qtyReserved", nullable: true })
  qtyReserved?: string;
}

@InputType("StockQuantWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockQuantWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint;

  @Field(() => ItemCondition, { name: "condition", nullable: true })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qtyOnHand", nullable: true })
  qtyOnHand?: string;

  @Field(() => DecimalScalar, { name: "qtyReserved", nullable: true })
  qtyReserved?: string;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockReservationCreateInput")
export class StockReservationCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => ReservationStatus, { name: "status", nullable: true })
  status?: ReservationStatus;

  @Field(() => GraphQLISODateTime, { name: "expiresAt", description: "Plazo configurable (RN-21, RF-03.6)" })
  expiresAt!: Date;

  @Field(() => String, { name: "releaseReason", nullable: true, description: "PAYMENT_REJECTED, ORDER_CANCELLED, EXPIRED" })
  releaseReason?: string | null;

  @Field(() => BigIntScalar, { name: "consumedMoveId", nullable: true, description: "Salida que consumió la reserva (D5)" })
  consumedMoveId?: bigint | null;
}

@InputType("StockReservationUpdateInput")
export class StockReservationUpdateInput {
  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => ReservationStatus, { name: "status", nullable: true })
  status?: ReservationStatus;

  @Field(() => GraphQLISODateTime, { name: "expiresAt", nullable: true })
  expiresAt?: Date;

  @Field(() => String, { name: "releaseReason", nullable: true })
  releaseReason?: string | null;

  @Field(() => BigIntScalar, { name: "consumedMoveId", nullable: true })
  consumedMoveId?: bigint | null;
}

@InputType("StockReservationWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockReservationWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => ReservationStatus, { name: "status", nullable: true })
  status?: ReservationStatus;

  @Field(() => GraphQLISODateTime, { name: "expiresAt", nullable: true })
  expiresAt?: Date;

  @Field(() => String, { name: "releaseReason", nullable: true })
  releaseReason?: string;

  @Field(() => BigIntScalar, { name: "consumedMoveId", nullable: true })
  consumedMoveId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("RepositionRuleCreateInput")
export class RepositionRuleCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("RepositionRuleUpdateInput")
export class RepositionRuleUpdateInput {
  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "preferredSupplierId", nullable: true })
  preferredSupplierId?: bigint | null;

  @Field(() => DecimalScalar, { name: "minQty", nullable: true })
  minQty?: string;

  @Field(() => DecimalScalar, { name: "maxQty", nullable: true })
  maxQty?: string;

  @Field(() => DecimalScalar, { name: "rotationIndex", nullable: true })
  rotationIndex?: string | null;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("RepositionRuleWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class RepositionRuleWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "preferredSupplierId", nullable: true })
  preferredSupplierId?: bigint;

  @Field(() => DecimalScalar, { name: "minQty", nullable: true })
  minQty?: string;

  @Field(() => DecimalScalar, { name: "maxQty", nullable: true })
  maxQty?: string;

  @Field(() => DecimalScalar, { name: "rotationIndex", nullable: true })
  rotationIndex?: string;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("ReasonStockMoveCreateInput")
export class ReasonStockMoveCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code", description: "PURCHASE_IN, SALE_OUT, WARRANTY_CUSTODY, SHRINKAGE_DAMAGE, COUNT_DIFF" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => Boolean, { name: "requiresApproval", nullable: true, description: "true para ajustes y mermas según RN-10" })
  requiresApproval?: boolean;
}

@InputType("ReasonStockMoveUpdateInput")
export class ReasonStockMoveUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "requiresApproval", nullable: true })
  requiresApproval?: boolean;
}

@InputType("ReasonStockMoveWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ReasonStockMoveWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => Boolean, { name: "requiresApproval", nullable: true })
  requiresApproval?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockPickingCreateInput")
export class StockPickingCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7 generado por el cliente; clave de idempotencia" })
  publicId?: string;

  @Field(() => String, { name: "pickingNumber" })
  pickingNumber!: string;

  @Field(() => PickingType, { name: "pickingType" })
  pickingType!: PickingType;

  @Field(() => PickingStatus, { name: "status", nullable: true })
  status?: PickingStatus;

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

  @Field(() => GraphQLISODateTime, { name: "completedAt", nullable: true })
  completedAt?: Date | null;
}

@InputType("StockPickingUpdateInput")
export class StockPickingUpdateInput {
  @Field(() => String, { name: "pickingNumber", nullable: true })
  pickingNumber?: string;

  @Field(() => PickingType, { name: "pickingType", nullable: true })
  pickingType?: PickingType;

  @Field(() => PickingStatus, { name: "status", nullable: true })
  status?: PickingStatus;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint | null;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true })
  warrantyClaimId?: bigint | null;

  @Field(() => BigIntScalar, { name: "inventoryCountId", nullable: true })
  inventoryCountId?: bigint | null;

  @Field(() => BigIntScalar, { name: "reasonId", nullable: true })
  reasonId?: bigint;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint | null;

  @Field(() => String, { name: "approvalReason", nullable: true })
  approvalReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "completedAt", nullable: true })
  completedAt?: Date | null;
}

@InputType("StockPickingWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockPickingWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "pickingNumber", nullable: true })
  pickingNumber?: string;

  @Field(() => PickingType, { name: "pickingType", nullable: true })
  pickingType?: PickingType;

  @Field(() => PickingStatus, { name: "status", nullable: true })
  status?: PickingStatus;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true })
  warrantyClaimId?: bigint;

  @Field(() => BigIntScalar, { name: "inventoryCountId", nullable: true })
  inventoryCountId?: bigint;

  @Field(() => BigIntScalar, { name: "reasonId", nullable: true })
  reasonId?: bigint;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => BigIntScalar, { name: "approvedBy", nullable: true })
  approvedBy?: bigint;

  @Field(() => String, { name: "approvalReason", nullable: true })
  approvalReason?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "completedAt", nullable: true })
  completedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("StockMoveCreateInput")
export class StockMoveCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => DecimalScalar, { name: "doneQty", nullable: true, description: "Cantidad física real recibida/movida" })
  doneQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => BigIntScalar, { name: "purchaseLineId", nullable: true, description: "Línea de compra que atiende (D4)" })
  purchaseLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true, description: "Línea de venta que atiende (D4)" })
  saleLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "reversesMoveId", nullable: true, description: "Movimiento que revierte (D4)" })
  reversesMoveId?: bigint | null;
}

@InputType("StockMoveUpdateInput")
export class StockMoveUpdateInput {
  @Field(() => BigIntScalar, { name: "pickingId", nullable: true })
  pickingId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => DecimalScalar, { name: "expectedQty", nullable: true })
  expectedQty?: string;

  @Field(() => DecimalScalar, { name: "doneQty", nullable: true })
  doneQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => BigIntScalar, { name: "purchaseLineId", nullable: true })
  purchaseLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "reversesMoveId", nullable: true })
  reversesMoveId?: bigint | null;
}

@InputType("StockMoveWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockMoveWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "pickingId", nullable: true })
  pickingId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => DecimalScalar, { name: "expectedQty", nullable: true })
  expectedQty?: string;

  @Field(() => DecimalScalar, { name: "doneQty", nullable: true })
  doneQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => BigIntScalar, { name: "purchaseLineId", nullable: true })
  purchaseLineId?: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint;

  @Field(() => BigIntScalar, { name: "reversesMoveId", nullable: true })
  reversesMoveId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockMoveLineCreateInput")
export class StockMoveLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "stockMoveId" })
  stockMoveId!: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => BigIntScalar, { name: "sourceLocationId" })
  sourceLocationId!: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId" })
  destLocationId!: bigint;

  @Field(() => ItemCondition, { name: "condition", nullable: true, description: "Disponible, dañada o en custodia (RF-03.2)" })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qty" })
  qty!: string;

  @Field(() => Boolean, { name: "scannedByCamera", nullable: true, description: "Trazabilidad de lectura móvil (SE-07)" })
  scannedByCamera?: boolean;
}

@InputType("StockMoveLineUpdateInput")
export class StockMoveLineUpdateInput {
  @Field(() => BigIntScalar, { name: "stockMoveId", nullable: true })
  stockMoveId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => ItemCondition, { name: "condition", nullable: true })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => Boolean, { name: "scannedByCamera", nullable: true })
  scannedByCamera?: boolean;
}

@InputType("StockMoveLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockMoveLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "stockMoveId", nullable: true })
  stockMoveId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint;

  @Field(() => BigIntScalar, { name: "sourceLocationId", nullable: true })
  sourceLocationId?: bigint;

  @Field(() => BigIntScalar, { name: "destLocationId", nullable: true })
  destLocationId?: bigint;

  @Field(() => ItemCondition, { name: "condition", nullable: true })
  condition?: ItemCondition;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => Boolean, { name: "scannedByCamera", nullable: true })
  scannedByCamera?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockInventoryCountCreateInput")
export class StockInventoryCountCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => BigIntScalar, { name: "locationId" })
  locationId!: bigint;

  @Field(() => InventoryCountStatus, { name: "status", nullable: true })
  status?: InventoryCountStatus;

  @Field(() => BigIntScalar, { name: "countedBy" })
  countedBy!: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true, description: "Gerente/Supervisor que aprueba el ajuste (RN-10)" })
  reviewedBy?: bigint | null;

  @Field(() => String, { name: "investigationCause", nullable: true, description: "Causa documentada obligatoria para aprobar diferencias (RF-03.4)" })
  investigationCause?: string | null;

  @Field(() => GraphQLISODateTime, { name: "countedAt", nullable: true })
  countedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date | null;
}

@InputType("StockInventoryCountUpdateInput")
export class StockInventoryCountUpdateInput {
  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => InventoryCountStatus, { name: "status", nullable: true })
  status?: InventoryCountStatus;

  @Field(() => BigIntScalar, { name: "countedBy", nullable: true })
  countedBy?: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint | null;

  @Field(() => String, { name: "investigationCause", nullable: true })
  investigationCause?: string | null;

  @Field(() => GraphQLISODateTime, { name: "countedAt", nullable: true })
  countedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date | null;
}

@InputType("StockInventoryCountWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockInventoryCountWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => BigIntScalar, { name: "locationId", nullable: true })
  locationId?: bigint;

  @Field(() => InventoryCountStatus, { name: "status", nullable: true })
  status?: InventoryCountStatus;

  @Field(() => BigIntScalar, { name: "countedBy", nullable: true })
  countedBy?: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint;

  @Field(() => String, { name: "investigationCause", nullable: true })
  investigationCause?: string;

  @Field(() => GraphQLISODateTime, { name: "countedAt", nullable: true })
  countedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("StockInventoryCountLineCreateInput")
export class StockInventoryCountLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("StockInventoryCountLineUpdateInput")
export class StockInventoryCountLineUpdateInput {
  @Field(() => BigIntScalar, { name: "inventoryCountId", nullable: true })
  inventoryCountId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint | null;

  @Field(() => DecimalScalar, { name: "systemQty", nullable: true })
  systemQty?: string;

  @Field(() => DecimalScalar, { name: "countedQty", nullable: true })
  countedQty?: string;

  @Field(() => DecimalScalar, { name: "differenceQty", nullable: true })
  differenceQty?: string;

  @Field(() => BigIntScalar, { name: "reasonId", nullable: true })
  reasonId?: bigint | null;
}

@InputType("StockInventoryCountLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockInventoryCountLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "inventoryCountId", nullable: true })
  inventoryCountId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "lotId", nullable: true })
  lotId?: bigint;

  @Field(() => DecimalScalar, { name: "systemQty", nullable: true })
  systemQty?: string;

  @Field(() => DecimalScalar, { name: "countedQty", nullable: true })
  countedQty?: string;

  @Field(() => DecimalScalar, { name: "differenceQty", nullable: true })
  differenceQty?: string;

  @Field(() => BigIntScalar, { name: "reasonId", nullable: true })
  reasonId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("StockLayerCreateInput")
export class StockLayerCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => BigIntScalar, { name: "stockMoveId" })
  stockMoveId!: bigint;

  @Field(() => DecimalScalar, { name: "initialQty" })
  initialQty!: string;

  @Field(() => DecimalScalar, { name: "remainingQty" })
  remainingQty!: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd" })
  unitCostUsd!: string;
}

@InputType("StockLayerUpdateInput")
export class StockLayerUpdateInput {
  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "stockMoveId", nullable: true })
  stockMoveId?: bigint;

  @Field(() => DecimalScalar, { name: "initialQty", nullable: true })
  initialQty?: string;

  @Field(() => DecimalScalar, { name: "remainingQty", nullable: true })
  remainingQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;
}

@InputType("StockLayerWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class StockLayerWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "stockMoveId", nullable: true })
  stockMoveId?: bigint;

  @Field(() => DecimalScalar, { name: "initialQty", nullable: true })
  initialQty?: string;

  @Field(() => DecimalScalar, { name: "remainingQty", nullable: true })
  remainingQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("PurchaseCreateInput")
export class PurchaseCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "orderNumber" })
  orderNumber!: string;

  @Field(() => BigIntScalar, { name: "supplierId" })
  supplierId!: bigint;

  @Field(() => BigIntScalar, { name: "currencyId" })
  currencyId!: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint | null;

  @Field(() => DecimalScalar, { name: "exchangeRateValue", nullable: true })
  exchangeRateValue?: string;

  @Field(() => PurchaseStatus, { name: "status", nullable: true })
  status?: PurchaseStatus;

  @Field(() => String, { name: "justification", nullable: true, description: "Justificación de reposición (SE-06)" })
  justification?: string | null;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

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
}

@InputType("PurchaseUpdateInput")
export class PurchaseUpdateInput {
  @Field(() => String, { name: "orderNumber", nullable: true })
  orderNumber?: string;

  @Field(() => BigIntScalar, { name: "supplierId", nullable: true })
  supplierId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint | null;

  @Field(() => DecimalScalar, { name: "exchangeRateValue", nullable: true })
  exchangeRateValue?: string;

  @Field(() => PurchaseStatus, { name: "status", nullable: true })
  status?: PurchaseStatus;

  @Field(() => String, { name: "justification", nullable: true })
  justification?: string | null;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint | null;

  @Field(() => String, { name: "reviewReason", nullable: true })
  reviewReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date | null;
}

@InputType("PurchaseWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PurchaseWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "orderNumber", nullable: true })
  orderNumber?: string;

  @Field(() => BigIntScalar, { name: "supplierId", nullable: true })
  supplierId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => DecimalScalar, { name: "exchangeRateValue", nullable: true })
  exchangeRateValue?: string;

  @Field(() => PurchaseStatus, { name: "status", nullable: true })
  status?: PurchaseStatus;

  @Field(() => String, { name: "justification", nullable: true })
  justification?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => BigIntScalar, { name: "reviewedBy", nullable: true })
  reviewedBy?: bigint;

  @Field(() => String, { name: "reviewReason", nullable: true })
  reviewReason?: string;

  @Field(() => GraphQLISODateTime, { name: "reviewedAt", nullable: true })
  reviewedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PurchaseLineCreateInput")
export class PurchaseLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "purchaseId" })
  purchaseId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => DecimalScalar, { name: "orderedQty" })
  orderedQty!: string;

  @Field(() => DecimalScalar, { name: "receivedQty", nullable: true })
  receivedQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd" })
  unitCostUsd!: string;

  @Field(() => DecimalScalar, { name: "subtotalWithTaxUsd" })
  subtotalWithTaxUsd!: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd" })
  subtotalUsd!: string;
}

@InputType("PurchaseLineUpdateInput")
export class PurchaseLineUpdateInput {
  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "orderedQty", nullable: true })
  orderedQty?: string;

  @Field(() => DecimalScalar, { name: "receivedQty", nullable: true })
  receivedQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalWithTaxUsd", nullable: true })
  subtotalWithTaxUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;
}

@InputType("PurchaseLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PurchaseLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "orderedQty", nullable: true })
  orderedQty?: string;

  @Field(() => DecimalScalar, { name: "receivedQty", nullable: true })
  receivedQty?: string;

  @Field(() => DecimalScalar, { name: "unitCostUsd", nullable: true })
  unitCostUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalWithTaxUsd", nullable: true })
  subtotalWithTaxUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("PromotionCreateInput")
export class PromotionCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime, { name: "startDate" })
  startDate!: Date;

  @Field(() => GraphQLISODateTime, { name: "endDate" })
  endDate!: Date;

  @Field(() => Boolean, { name: "isActive", nullable: true, description: "Destacada en catálogo web (RF-10.6, SC-03)" })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "createdBy" })
  createdBy!: bigint;
}

@InputType("PromotionUpdateInput")
export class PromotionUpdateInput {
  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime, { name: "startDate", nullable: true })
  startDate?: Date;

  @Field(() => GraphQLISODateTime, { name: "endDate", nullable: true })
  endDate?: Date;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;
}

@InputType("PromotionWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PromotionWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string;

  @Field(() => GraphQLISODateTime, { name: "startDate", nullable: true })
  startDate?: Date;

  @Field(() => GraphQLISODateTime, { name: "endDate", nullable: true })
  endDate?: Date;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => BigIntScalar, { name: "createdBy", nullable: true })
  createdBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PromotionLineCreateInput")
export class PromotionLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "promotionId" })
  promotionId!: bigint;

  @Field(() => BigIntScalar, { name: "productId" })
  productId!: bigint;

  @Field(() => DecimalScalar, { name: "promotionalPriceUsd" })
  promotionalPriceUsd!: string;

  @Field(() => DecimalScalar, { name: "discountPercentage", nullable: true })
  discountPercentage?: string | null;
}

@InputType("PromotionLineUpdateInput")
export class PromotionLineUpdateInput {
  @Field(() => BigIntScalar, { name: "promotionId", nullable: true })
  promotionId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "promotionalPriceUsd", nullable: true })
  promotionalPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "discountPercentage", nullable: true })
  discountPercentage?: string | null;
}

@InputType("PromotionLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PromotionLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "promotionId", nullable: true })
  promotionId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "promotionalPriceUsd", nullable: true })
  promotionalPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "discountPercentage", nullable: true })
  discountPercentage?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("SaleCreateInput")
export class SaleCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7 generado por el cliente; también es la clave de idempotencia" })
  publicId?: string;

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

  @Field(() => SaleStatus, { name: "status", nullable: true })
  status?: SaleStatus;

  @Field(() => Boolean, { name: "isCreditSale", nullable: true })
  isCreditSale?: boolean;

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

  @Field(() => DecimalScalar, { name: "discountUsd", nullable: true })
  discountUsd?: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd" })
  totalUsd!: string;

  @Field(() => DecimalScalar, { name: "totalVes" })
  totalVes!: string;

  @Field(() => DecimalScalar, { name: "balanceDueUsd", nullable: true, description: "Saldo pendiente en órdenes a crédito (RF-07.2)" })
  balanceDueUsd?: string;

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

  @Field(() => DeliveryType, { name: "deliveryType", nullable: true })
  deliveryType?: DeliveryType;

  @Field(() => FulfillmentStatus, { name: "fulfillmentStatus", nullable: true })
  fulfillmentStatus?: FulfillmentStatus;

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

  @Field(() => GraphQLISODateTime, { name: "confirmedAt", nullable: true })
  confirmedAt?: Date | null;
}

@InputType("SaleUpdateInput")
export class SaleUpdateInput {
  @Field(() => String, { name: "orderNumber", nullable: true })
  orderNumber?: string;

  @Field(() => BigIntScalar, { name: "customerId", nullable: true })
  customerId?: bigint;

  @Field(() => BigIntScalar, { name: "sellerId", nullable: true })
  sellerId?: bigint | null;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint | null;

  @Field(() => SalesChannel, { name: "channel", nullable: true })
  channel?: SalesChannel;

  @Field(() => SaleStatus, { name: "status", nullable: true })
  status?: SaleStatus;

  @Field(() => Boolean, { name: "isCreditSale", nullable: true })
  isCreditSale?: boolean;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint | null;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true })
  priceListId?: bigint | null;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", nullable: true })
  exchangeRateVes?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "discountUsd", nullable: true })
  discountUsd?: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalVes", nullable: true })
  totalVes?: string;

  @Field(() => DecimalScalar, { name: "balanceDueUsd", nullable: true })
  balanceDueUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "validUntil", nullable: true })
  validUntil?: Date | null;

  @Field(() => BigIntScalar, { name: "creditOverrideBy", nullable: true })
  creditOverrideBy?: bigint | null;

  @Field(() => String, { name: "creditOverrideReason", nullable: true })
  creditOverrideReason?: string | null;

  @Field(() => BigIntScalar, { name: "cancelledBy", nullable: true })
  cancelledBy?: bigint | null;

  @Field(() => String, { name: "cancelReason", nullable: true })
  cancelReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "cancelledAt", nullable: true })
  cancelledAt?: Date | null;

  @Field(() => DeliveryType, { name: "deliveryType", nullable: true })
  deliveryType?: DeliveryType;

  @Field(() => FulfillmentStatus, { name: "fulfillmentStatus", nullable: true })
  fulfillmentStatus?: FulfillmentStatus;

  @Field(() => String, { name: "deliveryAddress", nullable: true })
  deliveryAddress?: string | null;

  @Field(() => String, { name: "authorizedReceiver", nullable: true })
  authorizedReceiver?: string | null;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date | null;

  @Field(() => BigIntScalar, { name: "sentBy", nullable: true })
  sentBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "deliveredAt", nullable: true })
  deliveredAt?: Date | null;

  @Field(() => BigIntScalar, { name: "deliveredBy", nullable: true })
  deliveredBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "dueDate", nullable: true })
  dueDate?: Date | null;

  @Field(() => GraphQLISODateTime, { name: "confirmedAt", nullable: true })
  confirmedAt?: Date | null;
}

@InputType("SaleWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class SaleWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "orderNumber", nullable: true })
  orderNumber?: string;

  @Field(() => BigIntScalar, { name: "customerId", nullable: true })
  customerId?: bigint;

  @Field(() => BigIntScalar, { name: "sellerId", nullable: true })
  sellerId?: bigint;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint;

  @Field(() => SalesChannel, { name: "channel", nullable: true })
  channel?: SalesChannel;

  @Field(() => SaleStatus, { name: "status", nullable: true })
  status?: SaleStatus;

  @Field(() => Boolean, { name: "isCreditSale", nullable: true })
  isCreditSale?: boolean;

  @Field(() => BigIntScalar, { name: "paymentTermId", nullable: true })
  paymentTermId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => BigIntScalar, { name: "priceListId", nullable: true })
  priceListId?: bigint;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", nullable: true })
  exchangeRateVes?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "discountUsd", nullable: true })
  discountUsd?: string;

  @Field(() => DecimalScalar, { name: "taxTotalUsd", nullable: true })
  taxTotalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalVes", nullable: true })
  totalVes?: string;

  @Field(() => DecimalScalar, { name: "balanceDueUsd", nullable: true })
  balanceDueUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "validUntil", nullable: true })
  validUntil?: Date;

  @Field(() => BigIntScalar, { name: "creditOverrideBy", nullable: true })
  creditOverrideBy?: bigint;

  @Field(() => String, { name: "creditOverrideReason", nullable: true })
  creditOverrideReason?: string;

  @Field(() => BigIntScalar, { name: "cancelledBy", nullable: true })
  cancelledBy?: bigint;

  @Field(() => String, { name: "cancelReason", nullable: true })
  cancelReason?: string;

  @Field(() => GraphQLISODateTime, { name: "cancelledAt", nullable: true })
  cancelledAt?: Date;

  @Field(() => DeliveryType, { name: "deliveryType", nullable: true })
  deliveryType?: DeliveryType;

  @Field(() => FulfillmentStatus, { name: "fulfillmentStatus", nullable: true })
  fulfillmentStatus?: FulfillmentStatus;

  @Field(() => String, { name: "deliveryAddress", nullable: true })
  deliveryAddress?: string;

  @Field(() => String, { name: "authorizedReceiver", nullable: true })
  authorizedReceiver?: string;

  @Field(() => GraphQLISODateTime, { name: "sentAt", nullable: true })
  sentAt?: Date;

  @Field(() => BigIntScalar, { name: "sentBy", nullable: true })
  sentBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "deliveredAt", nullable: true })
  deliveredAt?: Date;

  @Field(() => BigIntScalar, { name: "deliveredBy", nullable: true })
  deliveredBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "dueDate", nullable: true })
  dueDate?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "confirmedAt", nullable: true })
  confirmedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("SaleLineCreateInput")
export class SaleLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("SaleLineUpdateInput")
export class SaleLineUpdateInput {
  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "promotionLineId", nullable: true })
  promotionLineId?: bigint | null;

  @Field(() => BigIntScalar, { name: "priceListRuleId", nullable: true })
  priceListRuleId?: bigint | null;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd", nullable: true })
  unitPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "unitPriceVes", nullable: true })
  unitPriceVes?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalVes", nullable: true })
  subtotalVes?: string;
}

@InputType("SaleLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class SaleLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "promotionLineId", nullable: true })
  promotionLineId?: bigint;

  @Field(() => BigIntScalar, { name: "priceListRuleId", nullable: true })
  priceListRuleId?: bigint;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd", nullable: true })
  unitPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "unitPriceVes", nullable: true })
  unitPriceVes?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalVes", nullable: true })
  subtotalVes?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("InvoiceCreateInput")
export class InvoiceCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("InvoiceUpdateInput")
export class InvoiceUpdateInput {
  @Field(() => InvoiceType, { name: "type", nullable: true })
  type?: InvoiceType;

  @Field(() => String, { name: "documentNumber", nullable: true })
  documentNumber?: string;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint | null;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint | null;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint | null;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true })
  warrantyClaimId?: bigint | null;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "issueDate", nullable: true })
  issueDate?: Date;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => DecimalScalar, { name: "rate", nullable: true })
  rate?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalVes", nullable: true })
  totalVes?: string;
}

@InputType("InvoiceWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class InvoiceWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => InvoiceType, { name: "type", nullable: true })
  type?: InvoiceType;

  @Field(() => String, { name: "documentNumber", nullable: true })
  documentNumber?: string;

  @Field(() => BigIntScalar, { name: "parentId", nullable: true })
  parentId?: bigint;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "purchaseId", nullable: true })
  purchaseId?: bigint;

  @Field(() => BigIntScalar, { name: "warrantyClaimId", nullable: true })
  warrantyClaimId?: bigint;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "issueDate", nullable: true })
  issueDate?: Date;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => DecimalScalar, { name: "rate", nullable: true })
  rate?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => DecimalScalar, { name: "totalVes", nullable: true })
  totalVes?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("InvoiceLineCreateInput")
export class InvoiceLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => DecimalScalar, { name: "taxAmountUsd", nullable: true })
  taxAmountUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd" })
  totalUsd!: string;
}

@InputType("InvoiceLineUpdateInput")
export class InvoiceLineUpdateInput {
  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "taxId", nullable: true })
  taxId?: bigint | null;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd", nullable: true })
  unitPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "taxAmountUsd", nullable: true })
  taxAmountUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;
}

@InputType("InvoiceLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class InvoiceLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => BigIntScalar, { name: "taxId", nullable: true })
  taxId?: bigint;

  @Field(() => DecimalScalar, { name: "qty", nullable: true })
  qty?: string;

  @Field(() => DecimalScalar, { name: "unitPriceUsd", nullable: true })
  unitPriceUsd?: string;

  @Field(() => DecimalScalar, { name: "subtotalUsd", nullable: true })
  subtotalUsd?: string;

  @Field(() => DecimalScalar, { name: "taxAmountUsd", nullable: true })
  taxAmountUsd?: string;

  @Field(() => DecimalScalar, { name: "totalUsd", nullable: true })
  totalUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("PaymentCreateInput")
export class PaymentCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7 generado por el cliente; clave de idempotencia" })
  publicId?: string;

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

  @Field(() => PaymentStatus, { name: "status", nullable: true })
  status?: PaymentStatus;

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
}

@InputType("PaymentUpdateInput")
export class PaymentUpdateInput {
  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId", nullable: true })
  paymentMethodId?: bigint;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint | null;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", nullable: true })
  exchangeRateVes?: string;

  @Field(() => DecimalScalar, { name: "amountOriginal", nullable: true })
  amountOriginal?: string;

  @Field(() => DecimalScalar, { name: "amountUsdEquivalent", nullable: true })
  amountUsdEquivalent?: string;

  @Field(() => String, { name: "referenceNumber", nullable: true })
  referenceNumber?: string | null;

  @Field(() => String, { name: "description", nullable: true })
  description?: string | null;

  @Field(() => String, { name: "receiptImageUrl", nullable: true })
  receiptImageUrl?: string | null;

  @Field(() => GraphQLJSON, { name: "aiExtraction", nullable: true })
  aiExtraction?: unknown | null;

  @Field(() => PaymentStatus, { name: "status", nullable: true })
  status?: PaymentStatus;

  @Field(() => GraphQLISODateTime, { name: "paymentDate", nullable: true })
  paymentDate?: Date;

  @Field(() => BigIntScalar, { name: "reportedBy", nullable: true })
  reportedBy?: bigint | null;

  @Field(() => BigIntScalar, { name: "verifiedBy", nullable: true })
  verifiedBy?: bigint | null;

  @Field(() => String, { name: "rejectionReason", nullable: true })
  rejectionReason?: string | null;

  @Field(() => GraphQLISODateTime, { name: "verifiedAt", nullable: true })
  verifiedAt?: Date | null;
}

@InputType("PaymentWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PaymentWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "partnerId", nullable: true })
  partnerId?: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId", nullable: true })
  paymentMethodId?: bigint;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => BigIntScalar, { name: "rateId", nullable: true })
  rateId?: bigint;

  @Field(() => DecimalScalar, { name: "exchangeRateVes", nullable: true })
  exchangeRateVes?: string;

  @Field(() => DecimalScalar, { name: "amountOriginal", nullable: true })
  amountOriginal?: string;

  @Field(() => DecimalScalar, { name: "amountUsdEquivalent", nullable: true })
  amountUsdEquivalent?: string;

  @Field(() => String, { name: "referenceNumber", nullable: true })
  referenceNumber?: string;

  @Field(() => String, { name: "description", nullable: true })
  description?: string;

  @Field(() => String, { name: "receiptImageUrl", nullable: true })
  receiptImageUrl?: string;

  @Field(() => PaymentStatus, { name: "status", nullable: true })
  status?: PaymentStatus;

  @Field(() => GraphQLISODateTime, { name: "paymentDate", nullable: true })
  paymentDate?: Date;

  @Field(() => BigIntScalar, { name: "reportedBy", nullable: true })
  reportedBy?: bigint;

  @Field(() => BigIntScalar, { name: "verifiedBy", nullable: true })
  verifiedBy?: bigint;

  @Field(() => String, { name: "rejectionReason", nullable: true })
  rejectionReason?: string;

  @Field(() => GraphQLISODateTime, { name: "verifiedAt", nullable: true })
  verifiedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("PaymentPartialCreateInput")
export class PaymentPartialCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "paymentId" })
  paymentId!: bigint;

  @Field(() => BigIntScalar, { name: "saleId", description: "Orden de venta a la que se imputa el pago (RF-07.4)" })
  saleId!: bigint;

  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint | null;

  @Field(() => DecimalScalar, { name: "amountAppliedUsd" })
  amountAppliedUsd!: string;

  @Field(() => GraphQLISODateTime, { name: "appliedAt", nullable: true })
  appliedAt?: Date;
}

@InputType("PaymentPartialUpdateInput")
export class PaymentPartialUpdateInput {
  @Field(() => BigIntScalar, { name: "paymentId", nullable: true })
  paymentId?: bigint;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint | null;

  @Field(() => DecimalScalar, { name: "amountAppliedUsd", nullable: true })
  amountAppliedUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "appliedAt", nullable: true })
  appliedAt?: Date;
}

@InputType("PaymentPartialWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class PaymentPartialWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "paymentId", nullable: true })
  paymentId?: bigint;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "invoiceId", nullable: true })
  invoiceId?: bigint;

  @Field(() => DecimalScalar, { name: "amountAppliedUsd", nullable: true })
  amountAppliedUsd?: string;

  @Field(() => GraphQLISODateTime, { name: "appliedAt", nullable: true })
  appliedAt?: Date;
}

@InputType("POSCreateInput")
export class POSCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => String, { name: "code", description: "CAJA-01, CAJA-02" })
  code!: string;

  @Field(() => String, { name: "name" })
  name!: string;

  @Field(() => BigIntScalar, { name: "warehouseId" })
  warehouseId!: bigint;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("POSUpdateInput")
export class POSUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;
}

@InputType("POSWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class POSWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "name", nullable: true })
  name?: string;

  @Field(() => BigIntScalar, { name: "warehouseId", nullable: true })
  warehouseId?: bigint;

  @Field(() => Boolean, { name: "isActive", nullable: true })
  isActive?: boolean;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("POSSessionCreateInput")
export class POSSessionCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "posId" })
  posId!: bigint;

  @Field(() => BigIntScalar, { name: "cashierId" })
  cashierId!: bigint;

  @Field(() => POSSessionStatus, { name: "status", nullable: true })
  status?: POSSessionStatus;

  @Field(() => GraphQLISODateTime, { name: "openedAt", nullable: true })
  openedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "closedAt", nullable: true })
  closedAt?: Date | null;

  @Field(() => BigIntScalar, { name: "differenceAuthorizedBy", nullable: true })
  differenceAuthorizedBy?: bigint | null;

  @Field(() => String, { name: "differenceAuthorizationReason", nullable: true })
  differenceAuthorizationReason?: string | null;
}

@InputType("POSSessionUpdateInput")
export class POSSessionUpdateInput {
  @Field(() => BigIntScalar, { name: "posId", nullable: true })
  posId?: bigint;

  @Field(() => BigIntScalar, { name: "cashierId", nullable: true })
  cashierId?: bigint;

  @Field(() => POSSessionStatus, { name: "status", nullable: true })
  status?: POSSessionStatus;

  @Field(() => GraphQLISODateTime, { name: "openedAt", nullable: true })
  openedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "closedAt", nullable: true })
  closedAt?: Date | null;

  @Field(() => BigIntScalar, { name: "differenceAuthorizedBy", nullable: true })
  differenceAuthorizedBy?: bigint | null;

  @Field(() => String, { name: "differenceAuthorizationReason", nullable: true })
  differenceAuthorizationReason?: string | null;
}

@InputType("POSSessionWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class POSSessionWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "posId", nullable: true })
  posId?: bigint;

  @Field(() => BigIntScalar, { name: "cashierId", nullable: true })
  cashierId?: bigint;

  @Field(() => POSSessionStatus, { name: "status", nullable: true })
  status?: POSSessionStatus;

  @Field(() => GraphQLISODateTime, { name: "openedAt", nullable: true })
  openedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "closedAt", nullable: true })
  closedAt?: Date;

  @Field(() => BigIntScalar, { name: "differenceAuthorizedBy", nullable: true })
  differenceAuthorizedBy?: bigint;

  @Field(() => String, { name: "differenceAuthorizationReason", nullable: true })
  differenceAuthorizationReason?: string;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("POSSessionLineCreateInput")
export class POSSessionLineCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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
}

@InputType("POSSessionLineUpdateInput")
export class POSSessionLineUpdateInput {
  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId", nullable: true })
  paymentMethodId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => DecimalScalar, { name: "expectedAmount", nullable: true })
  expectedAmount?: string;

  @Field(() => DecimalScalar, { name: "countedAmount", nullable: true })
  countedAmount?: string;

  @Field(() => DecimalScalar, { name: "differenceAmount", nullable: true })
  differenceAmount?: string;
}

@InputType("POSSessionLineWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class POSSessionLineWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "posSessionId", nullable: true })
  posSessionId?: bigint;

  @Field(() => BigIntScalar, { name: "paymentMethodId", nullable: true })
  paymentMethodId?: bigint;

  @Field(() => BigIntScalar, { name: "currencyId", nullable: true })
  currencyId?: bigint;

  @Field(() => DecimalScalar, { name: "expectedAmount", nullable: true })
  expectedAmount?: string;

  @Field(() => DecimalScalar, { name: "countedAmount", nullable: true })
  countedAmount?: string;

  @Field(() => DecimalScalar, { name: "differenceAmount", nullable: true })
  differenceAmount?: string;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("WarrantyClaimCreateInput")
export class WarrantyClaimCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => WarrantyStatus, { name: "status", nullable: true })
  status?: WarrantyStatus;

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

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;
}

@InputType("WarrantyClaimUpdateInput")
export class WarrantyClaimUpdateInput {
  @Field(() => String, { name: "claimNumber", nullable: true })
  claimNumber?: string;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint;

  @Field(() => BigIntScalar, { name: "customerId", nullable: true })
  customerId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "claimedQty", nullable: true })
  claimedQty?: string;

  @Field(() => WarrantyStatus, { name: "status", nullable: true })
  status?: WarrantyStatus;

  @Field(() => String, { name: "customerDeclaredReason", nullable: true })
  customerDeclaredReason?: string;

  @Field(() => GraphQLJSON, { name: "evidenceUrls", nullable: true })
  evidenceUrls?: unknown | null;

  @Field(() => String, { name: "verifiedTechnicalCause", nullable: true })
  verifiedTechnicalCause?: string | null;

  @Field(() => String, { name: "resolutionType", nullable: true })
  resolutionType?: string | null;

  @Field(() => String, { name: "resolutionNotes", nullable: true })
  resolutionNotes?: string | null;

  @Field(() => BigIntScalar, { name: "evaluatedBy", nullable: true })
  evaluatedBy?: bigint | null;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date | null;
}

@InputType("WarrantyClaimWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class WarrantyClaimWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "claimNumber", nullable: true })
  claimNumber?: string;

  @Field(() => BigIntScalar, { name: "saleId", nullable: true })
  saleId?: bigint;

  @Field(() => BigIntScalar, { name: "saleLineId", nullable: true })
  saleLineId?: bigint;

  @Field(() => BigIntScalar, { name: "customerId", nullable: true })
  customerId?: bigint;

  @Field(() => BigIntScalar, { name: "productId", nullable: true })
  productId?: bigint;

  @Field(() => DecimalScalar, { name: "claimedQty", nullable: true })
  claimedQty?: string;

  @Field(() => WarrantyStatus, { name: "status", nullable: true })
  status?: WarrantyStatus;

  @Field(() => String, { name: "customerDeclaredReason", nullable: true })
  customerDeclaredReason?: string;

  @Field(() => String, { name: "verifiedTechnicalCause", nullable: true })
  verifiedTechnicalCause?: string;

  @Field(() => String, { name: "resolutionType", nullable: true })
  resolutionType?: string;

  @Field(() => String, { name: "resolutionNotes", nullable: true })
  resolutionNotes?: string;

  @Field(() => BigIntScalar, { name: "evaluatedBy", nullable: true })
  evaluatedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "resolvedAt", nullable: true })
  resolvedAt?: Date;

  @Field(() => GraphQLISODateTime, { name: "updatedAt", nullable: true })
  updatedAt?: Date;
}

@InputType("ProcedureDocumentCreateInput")
export class ProcedureDocumentCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => Boolean, { name: "isCurrent", nullable: true })
  isCurrent?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy" })
  publishedBy!: bigint;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date;
}

@InputType("ProcedureDocumentUpdateInput")
export class ProcedureDocumentUpdateInput {
  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "docType", nullable: true })
  docType?: string;

  @Field(() => String, { name: "contentMarkdown", nullable: true })
  contentMarkdown?: string;

  @Field(() => String, { name: "version", nullable: true })
  version?: string;

  @Field(() => BigIntScalar, { name: "replacesDocumentId", nullable: true })
  replacesDocumentId?: bigint | null;

  @Field(() => Boolean, { name: "isCurrent", nullable: true })
  isCurrent?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true })
  publishedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date;
}

@InputType("ProcedureDocumentWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ProcedureDocumentWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => String, { name: "code", nullable: true })
  code?: string;

  @Field(() => String, { name: "title", nullable: true })
  title?: string;

  @Field(() => String, { name: "docType", nullable: true })
  docType?: string;

  @Field(() => String, { name: "contentMarkdown", nullable: true })
  contentMarkdown?: string;

  @Field(() => String, { name: "version", nullable: true })
  version?: string;

  @Field(() => BigIntScalar, { name: "replacesDocumentId", nullable: true })
  replacesDocumentId?: bigint;

  @Field(() => Boolean, { name: "isCurrent", nullable: true })
  isCurrent?: boolean;

  @Field(() => BigIntScalar, { name: "publishedBy", nullable: true })
  publishedBy?: bigint;

  @Field(() => GraphQLISODateTime, { name: "publishedAt", nullable: true })
  publishedAt?: Date;
}

@InputType("ProcedureRoleAccessCreateInput")
export class ProcedureRoleAccessCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "procedureDocumentId" })
  procedureDocumentId!: bigint;

  @Field(() => BigIntScalar, { name: "roleId" })
  roleId!: bigint;
}

@InputType("ProcedureRoleAccessUpdateInput")
export class ProcedureRoleAccessUpdateInput {
  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint;

  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;
}

@InputType("ProcedureRoleAccessWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class ProcedureRoleAccessWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint;

  @Field(() => BigIntScalar, { name: "roleId", nullable: true })
  roleId?: bigint;

  @Field(() => GraphQLISODateTime, { name: "createdAt", nullable: true })
  createdAt?: Date;
}

@InputType("SupervisedPracticeCreateInput")
export class SupervisedPracticeCreateInput {
  @Field(() => String, { name: "publicId", nullable: true, description: "UUIDv7" })
  publicId?: string;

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

  @Field(() => GraphQLISODateTime, { name: "practicedAt", nullable: true })
  practicedAt?: Date;
}

@InputType("SupervisedPracticeUpdateInput")
export class SupervisedPracticeUpdateInput {
  @Field(() => BigIntScalar, { name: "traineeUserId", nullable: true })
  traineeUserId?: bigint;

  @Field(() => BigIntScalar, { name: "supervisorUserId", nullable: true })
  supervisorUserId?: bigint;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint;

  @Field(() => String, { name: "result", nullable: true })
  result?: string;

  @Field(() => String, { name: "observations", nullable: true })
  observations?: string | null;

  @Field(() => GraphQLISODateTime, { name: "practicedAt", nullable: true })
  practicedAt?: Date;
}

@InputType("SupervisedPracticeWhereInput", { description: 'Equality filter; the given fields are combined with AND' })
export class SupervisedPracticeWhereInput {
  @Field(() => BigIntScalar, { name: "id", nullable: true })
  id?: bigint;

  @Field(() => String, { name: "publicId", nullable: true })
  publicId?: string;

  @Field(() => BigIntScalar, { name: "traineeUserId", nullable: true })
  traineeUserId?: bigint;

  @Field(() => BigIntScalar, { name: "supervisorUserId", nullable: true })
  supervisorUserId?: bigint;

  @Field(() => BigIntScalar, { name: "procedureDocumentId", nullable: true })
  procedureDocumentId?: bigint;

  @Field(() => String, { name: "result", nullable: true })
  result?: string;

  @Field(() => String, { name: "observations", nullable: true })
  observations?: string;

  @Field(() => GraphQLISODateTime, { name: "practicedAt", nullable: true })
  practicedAt?: Date;
}
