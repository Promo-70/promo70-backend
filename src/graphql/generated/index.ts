// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { UserResolver } from './resolvers/user.resolver.js';
import { RoleResolver } from './resolvers/role.resolver.js';
import { PermissionResolver } from './resolvers/permission.resolver.js';
import { RolePermissionResolver } from './resolvers/role-permission.resolver.js';
import { UserRoleResolver } from './resolvers/user-role.resolver.js';
import { SystemParameterResolver } from './resolvers/system-parameter.resolver.js';
import { AuditLogResolver } from './resolvers/audit-log.resolver.js';
import { ImportBatchResolver } from './resolvers/import-batch.resolver.js';
import { UserDeviceResolver } from './resolvers/user-device.resolver.js';
import { NotificationLogResolver } from './resolvers/notification-log.resolver.js';
import { SyncQueueLogResolver } from './resolvers/sync-queue-log.resolver.js';
import { CurrencyResolver } from './resolvers/currency.resolver.js';
import { RateResolver } from './resolvers/rate.resolver.js';
import { PaymentTermResolver } from './resolvers/payment-term.resolver.js';
import { PaymentTermLineResolver } from './resolvers/payment-term-line.resolver.js';
import { PaymentMethodResolver } from './resolvers/payment-method.resolver.js';
import { TaxResolver } from './resolvers/tax.resolver.js';
import { PartnerResolver } from './resolvers/partner.resolver.js';
import { CarBrandResolver } from './resolvers/car-brand.resolver.js';
import { CarModelResolver } from './resolvers/car-model.resolver.js';
import { EngineResolver } from './resolvers/engine.resolver.js';
import { CarResolver } from './resolvers/car.resolver.js';
import { ClientCarResolver } from './resolvers/client-car.resolver.js';
import { CategoryUnitMeasureResolver } from './resolvers/category-unit-measure.resolver.js';
import { UnitMeasureResolver } from './resolvers/unit-measure.resolver.js';
import { ProductCategoryResolver } from './resolvers/product-category.resolver.js';
import { ManufacturerResolver } from './resolvers/manufacturer.resolver.js';
import { ProductResolver } from './resolvers/product.resolver.js';
import { TechnicalSourceResolver } from './resolvers/technical-source.resolver.js';
import { ProductAlternateCodeResolver } from './resolvers/product-alternate-code.resolver.js';
import { ProductEquivalenceResolver } from './resolvers/product-equivalence.resolver.js';
import { ProductCompatibilityResolver } from './resolvers/product-compatibility.resolver.js';
import { KnowledgeChunkResolver } from './resolvers/knowledge-chunk.resolver.js';
import { ControlQueryResolver } from './resolvers/control-query.resolver.js';
import { ControlQueryRunResolver } from './resolvers/control-query-run.resolver.js';
import { AssistantQueryResolver } from './resolvers/assistant-query.resolver.js';
import { WarehouseResolver } from './resolvers/warehouse.resolver.js';
import { StockLocationResolver } from './resolvers/stock-location.resolver.js';
import { LotResolver } from './resolvers/lot.resolver.js';
import { StockQuantResolver } from './resolvers/stock-quant.resolver.js';
import { StockReservationResolver } from './resolvers/stock-reservation.resolver.js';
import { RepositionRuleResolver } from './resolvers/reposition-rule.resolver.js';
import { ReasonStockMoveResolver } from './resolvers/reason-stock-move.resolver.js';
import { StockPickingResolver } from './resolvers/stock-picking.resolver.js';
import { StockMoveResolver } from './resolvers/stock-move.resolver.js';
import { StockMoveLineResolver } from './resolvers/stock-move-line.resolver.js';
import { StockInventoryCountResolver } from './resolvers/stock-inventory-count.resolver.js';
import { StockInventoryCountLineResolver } from './resolvers/stock-inventory-count-line.resolver.js';
import { StockLayerResolver } from './resolvers/stock-layer.resolver.js';
import { PurchaseResolver } from './resolvers/purchase.resolver.js';
import { PurchaseLineResolver } from './resolvers/purchase-line.resolver.js';
import { PriceListResolver } from './resolvers/price-list.resolver.js';
import { PriceListRuleResolver } from './resolvers/price-list-rule.resolver.js';
import { PriceListCustomerCategoryResolver } from './resolvers/price-list-customer-category.resolver.js';
import { PromotionResolver } from './resolvers/promotion.resolver.js';
import { PromotionLineResolver } from './resolvers/promotion-line.resolver.js';
import { SaleResolver } from './resolvers/sale.resolver.js';
import { SaleLineResolver } from './resolvers/sale-line.resolver.js';
import { InvoiceResolver } from './resolvers/invoice.resolver.js';
import { InvoiceLineResolver } from './resolvers/invoice-line.resolver.js';
import { PaymentResolver } from './resolvers/payment.resolver.js';
import { PaymentPartialResolver } from './resolvers/payment-partial.resolver.js';
import { POSResolver } from './resolvers/pos.resolver.js';
import { POSSessionResolver } from './resolvers/pos-session.resolver.js';
import { POSSessionLineResolver } from './resolvers/pos-session-line.resolver.js';
import { WarrantyClaimResolver } from './resolvers/warranty-claim.resolver.js';
import { ProcedureDocumentResolver } from './resolvers/procedure-document.resolver.js';
import { ProcedureRoleAccessResolver } from './resolvers/procedure-role-access.resolver.js';
import { SupervisedPracticeResolver } from './resolvers/supervised-practice.resolver.js';

export const GENERATED_RESOLVERS = [
  UserResolver,
  RoleResolver,
  PermissionResolver,
  RolePermissionResolver,
  UserRoleResolver,
  SystemParameterResolver,
  AuditLogResolver,
  ImportBatchResolver,
  UserDeviceResolver,
  NotificationLogResolver,
  SyncQueueLogResolver,
  CurrencyResolver,
  RateResolver,
  PaymentTermResolver,
  PaymentTermLineResolver,
  PaymentMethodResolver,
  TaxResolver,
  PartnerResolver,
  CarBrandResolver,
  CarModelResolver,
  EngineResolver,
  CarResolver,
  ClientCarResolver,
  CategoryUnitMeasureResolver,
  UnitMeasureResolver,
  ProductCategoryResolver,
  ManufacturerResolver,
  ProductResolver,
  TechnicalSourceResolver,
  ProductAlternateCodeResolver,
  ProductEquivalenceResolver,
  ProductCompatibilityResolver,
  KnowledgeChunkResolver,
  ControlQueryResolver,
  ControlQueryRunResolver,
  AssistantQueryResolver,
  WarehouseResolver,
  StockLocationResolver,
  LotResolver,
  StockQuantResolver,
  StockReservationResolver,
  RepositionRuleResolver,
  ReasonStockMoveResolver,
  StockPickingResolver,
  StockMoveResolver,
  StockMoveLineResolver,
  StockInventoryCountResolver,
  StockInventoryCountLineResolver,
  StockLayerResolver,
  PurchaseResolver,
  PurchaseLineResolver,
  PriceListResolver,
  PriceListRuleResolver,
  PriceListCustomerCategoryResolver,
  PromotionResolver,
  PromotionLineResolver,
  SaleResolver,
  SaleLineResolver,
  InvoiceResolver,
  InvoiceLineResolver,
  PaymentResolver,
  PaymentPartialResolver,
  POSResolver,
  POSSessionResolver,
  POSSessionLineResolver,
  WarrantyClaimResolver,
  ProcedureDocumentResolver,
  ProcedureRoleAccessResolver,
  SupervisedPracticeResolver,
];
