// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { registerEnumType } from '@nestjs/graphql';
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
} from '../../generated/prisma/enums.js';

registerEnumType(ProductFitmentType, { name: "ProductFitmentType" });
registerEnumType(EngineFuelType, { name: "EngineFuelType" });
registerEnumType(TransmissionType, { name: "TransmissionType" });
registerEnumType(DriveType, { name: "DriveType" });
registerEnumType(PartnerType, { name: "PartnerType" });
registerEnumType(CustomerCategory, { name: "CustomerCategory" });
registerEnumType(SaleStatus, { name: "SaleStatus" });
registerEnumType(DeliveryType, { name: "DeliveryType" });
registerEnumType(FulfillmentStatus, { name: "FulfillmentStatus" });
registerEnumType(PurchaseStatus, { name: "PurchaseStatus" });
registerEnumType(StockLocationType, { name: "StockLocationType" });
registerEnumType(ItemCondition, { name: "ItemCondition" });
registerEnumType(PickingType, { name: "PickingType" });
registerEnumType(PickingStatus, { name: "PickingStatus" });
registerEnumType(InventoryCountStatus, { name: "InventoryCountStatus" });
registerEnumType(InvoiceType, { name: "InvoiceType" });
registerEnumType(PaymentStatus, { name: "PaymentStatus" });
registerEnumType(WarrantyStatus, { name: "WarrantyStatus" });
registerEnumType(SyncOperationStatus, { name: "SyncOperationStatus" });
registerEnumType(POSSessionStatus, { name: "POSSessionStatus" });
registerEnumType(UnitMeasureType, { name: "UnitMeasureType" });
registerEnumType(SalesChannel, { name: "SalesChannel" });
registerEnumType(ReservationStatus, { name: "ReservationStatus" });
registerEnumType(UserTokenType, { name: "UserTokenType" });
registerEnumType(DevicePlatform, { name: "DevicePlatform" });
registerEnumType(NotificationType, { name: "NotificationType" });
registerEnumType(AssistantQueryStatus, { name: "AssistantQueryStatus" });
registerEnumType(ImportStatus, { name: "ImportStatus" });

export {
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
};
