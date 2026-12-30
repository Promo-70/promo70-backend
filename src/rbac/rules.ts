import { P } from './generated/permissions.js';
import { ANY_AUTHENTICATED, type RuleMap } from './rbac.types.js';

/**
 * Hand-written authorization rules for custom modules (auth, catalog, price-lists)
 * and field-level permissions. Coordinates follow GraphQL schema coordinates (`Type.field`).
 */
export const MANUAL_RULES: RuleMap = {
  // Auth & RBAC self/admin
  'Query.me': ANY_AUTHENTICATED,
  'Query.myPermissions': ANY_AUTHENTICATED,
  'Mutation.logout': ANY_AUTHENTICATED,
  'Mutation.logoutAll': ANY_AUTHENTICATED,
  // Staff accounts (PL-16): the generic User mutations are not generated
  'Mutation.createStaffUser': [P.security.user.create],
  'Mutation.setUserActive': [P.security.user.update],
  'Query.roles': ['rbac.manage'],
  'Query.permissions': ['rbac.manage'],
  'Mutation.assignRole': ['rbac.manage'],
  'Mutation.revokeRole': ['rbac.manage'],
  'Mutation.grantPermission': ['rbac.manage'],
  'Mutation.revokePermission': ['rbac.manage'],

  // Audit log (PL-03): read-only queries and sensitive JSON payload fields
  'Query.auditLogs': ['audit.log.read'],
  'Query.auditLogsCount': ['audit.log.read'],
  'AuditLog.oldValues': ['audit.log.read'],
  'AuditLog.newValues': ['audit.log.read'],
  // Relation fields that reach AuditLog rows: without a rule a non-root field is open to any user
  'User.auditLogs': ['audit.log.read'],
  // Procedures & internal cases (TH-01 / TH-02)
  'Query.procedureDocuments': ['procedures.document.read'],
  'Query.procedureDocument': ['procedures.document.read'],
  'Query.askProcedureAssistant': ['procedures.document.read'],
  'Query.procedureDocumentHistory': ['procedures.document.manage'],
  'Mutation.publishProcedureDocument': ['procedures.document.publish'],
  'Mutation.recordSupervisedPractice': ['procedures.practice.record'],
  'Query.supervisedPractices': [
    'procedures.document.read',
    'procedures.practice.read',
  ],
  // Generated relation fields that reach procedure data bypass the role filter of the module's
  // queries, so they are limited to the roles that already see every document/practice.
  'User.procedureDocuments': ['procedures.document.manage'],
  'Role.procedureRoleAccesses': ['procedures.document.manage'],
  'KnowledgeChunk.procedureDocument': ['procedures.document.manage'],
  'ProcedureRoleAccess.procedureDocument': ['procedures.document.manage'],
  'SupervisedPractice.procedureDocument': ['procedures.document.manage'],
  'ProcedureDocument.replacesDocument': ['procedures.document.manage'],
  'ProcedureDocument.procedureDocumentsAsReplacesDocument': [
    'procedures.document.manage',
  ],
  'ProcedureDocument.procedureRoleAccesses': ['procedures.document.manage'],
  'ProcedureDocument.knowledgeChunks': ['procedures.document.manage'],
  'ProcedureDocument.supervisedPractices': ['procedures.practice.read'],
  'User.supervisedPracticesAsTraineeUser': ['procedures.practice.read'],
  'User.supervisedPracticesAsSupervisorUser': ['procedures.practice.read'],
  // Promotions & marketing contact consent (SC-03)
  'Query.myMarketingConsent': ANY_AUTHENTICATED,
  'Mutation.setMarketingConsent': ANY_AUTHENTICATED,
  'Query.promotions': ['promotions.promotion.read'],
  'Query.promotion': ['promotions.promotion.read'],
  'Mutation.createPromotion': ['promotions.promotion.create'],
  'Mutation.updatePromotion': ['promotions.promotion.update'],
  'Mutation.withdrawPromotion': ['promotions.promotion.update'],
  'Mutation.addPromotionLine': ['promotions.promotion.update'],
  'Mutation.updatePromotionLine': ['promotions.promotion.update'],
  'Mutation.removePromotionLine': ['promotions.promotion.delete'],

  // Sensitive fields (RF-04): every cost column, also nullable in scripts/dbml/to-graphql.mjs (SENSITIVE_NULLABLE_FIELDS)
  'Product.costUsd': ['pricing.cost.read'],
  'Product.costVes': ['pricing.cost.read'],
  'StockMove.unitCostUsd': ['pricing.cost.read'],
  'StockLayer.unitCostUsd': ['pricing.cost.read'],
  'PurchaseLine.unitCostUsd': ['pricing.cost.read'],

  // Catalog: categories
  'Query.productCategories': [P.catalog.productCategory.read],
  'Query.productCategoriesCount': [P.catalog.productCategory.read],
  'Query.productCategory': [P.catalog.productCategory.read],
  'Mutation.createProductCategory': [P.catalog.productCategory.create],
  'Mutation.updateProductCategory': [P.catalog.productCategory.update],
  'Mutation.deleteProductCategory': [P.catalog.productCategory.delete],

  // Catalog: products
  'Query.products': [P.catalog.product.read],
  'Query.productsCount': [P.catalog.product.read],
  'Query.product': [P.catalog.product.read],
  'Mutation.createProduct': [P.catalog.product.create],
  'Mutation.updateProduct': [P.catalog.product.update],
  'Mutation.deleteProduct': [P.catalog.product.delete],

  // Catalog: alternate codes
  'Query.productAlternateCodes': [P.catalog.productAlternateCode.read],
  'Mutation.createProductAlternateCode': [
    P.catalog.productAlternateCode.create,
  ],
  'Mutation.updateProductAlternateCode': [
    P.catalog.productAlternateCode.update,
  ],
  'Mutation.deleteProductAlternateCode': [
    P.catalog.productAlternateCode.delete,
  ],

  // Catalog: equivalences
  'Query.productEquivalences': [P.catalog.productEquivalence.read],
  'Mutation.createProductEquivalence': [P.catalog.productEquivalence.create],
  'Mutation.updateProductEquivalence': [P.catalog.productEquivalence.update],
  'Mutation.deleteProductEquivalence': [P.catalog.productEquivalence.delete],

  // Catalog: compatibilities
  'Query.productCompatibilities': [P.catalog.productCompatibility.read],
  'Mutation.createProductCompatibility': [
    P.catalog.productCompatibility.create,
  ],
  'Mutation.updateProductCompatibility': [
    P.catalog.productCompatibility.update,
  ],
  'Mutation.deleteProductCompatibility': [
    P.catalog.productCompatibility.delete,
  ],

  // Technical sources (SE-04): publishing is separate from uploading so it can be another person (RN-25)
  'Query.technicalSources': [P.catalog.technicalSource.read],
  'Query.technicalSourcesCount': [P.catalog.technicalSource.read],
  'Query.technicalSource': [P.catalog.technicalSource.read],
  'Query.controlQueryRuns': [P.catalog.technicalSource.read],
  'Mutation.requestTechnicalSourceUpload': ['catalog.technicalSource.upload'],
  'Mutation.uploadTechnicalSource': ['catalog.technicalSource.upload'],
  'Mutation.runControlQueries': [
    'catalog.technicalSource.upload',
    'catalog.technicalSource.publish',
  ],
  'Mutation.publishTechnicalSource': ['catalog.technicalSource.publish'],

  // Template imports (PL-19); createImportBatch also checks the permission of the type (imports.products.create, ...)
  'Query.importBatches': ['imports.batch.read'],
  'Query.importBatchesCount': ['imports.batch.read'],
  'Query.importBatch': ['imports.batch.read'],
  'Query.importTemplate': ['imports.batch.create'],
  'Mutation.requestImportUpload': ['imports.batch.create'],
  'Mutation.createImportBatch': ['imports.batch.create'],
  'Mutation.approveImportBatch': ['imports.batch.approve'],
  'Mutation.rejectImportBatch': ['imports.batch.approve'],

  // Partners (GC-04): staff CRUD; every user reads and edits their own record
  'Query.partners': [P.partners.partner.read],
  'Query.partnersCount': [P.partners.partner.read],
  'Query.partner': [P.partners.partner.read],
  'Mutation.createPartner': [P.partners.partner.create],
  'Mutation.updatePartner': [P.partners.partner.update],
  'Mutation.deletePartner': [P.partners.partner.delete],
  'Query.myPartner': ANY_AUTHENTICATED,
  'Mutation.updateMyPartner': ANY_AUTHENTICATED,

  // Quotations (GC-04): customers work with their own (the service filters by partner);
  // staff need sales.quote.read to see all and sales.quote.create to quote or convert for a customer
  'Query.myQuotes': ANY_AUTHENTICATED,
  'Query.quote': ANY_AUTHENTICATED,
  'Mutation.requestQuote': ANY_AUTHENTICATED,
  'Mutation.requote': ANY_AUTHENTICATED,
  'Query.quotes': ['sales.quote.read'],
  'Query.quotesCount': ['sales.quote.read'],

  // Counter sales (GC-03)
  'Query.salesOrders': ['sales.order.read'],
  'Query.salesOrder': ['sales.order.read'],
  'Query.salesOrderPayments': ['sales.order.read'],
  'Query.salesOrderInvoices': ['sales.order.read'],
  'Mutation.createCounterOrder': ['sales.order.create'],
  // Lists a sale for a customer can use; choosing one (priceListId) needs the same permission,
  // checked in the services of requestQuote and createCounterOrder
  'Query.customerPriceLists': ['sales.priceList.override'],
  'Mutation.registerOrderPayment': ['sales.payment.create'],
  'Mutation.confirmCounterOrder': ['sales.order.confirm'],
  // Annulment of a confirmed sale (GC-10): supervisor only (RN-22)
  'Mutation.cancelSale': ['sales.order.cancel'],

  // Online orders (GC-05): customers place, see and pay their own (the service filters by partner);
  // staff need orders.order.read to see all
  'Query.myOrders': ANY_AUTHENTICATED,
  'Query.myOrdersCount': ANY_AUTHENTICATED,
  'Query.myOrder': ANY_AUTHENTICATED,
  'Query.order': ANY_AUTHENTICATED,
  'Query.orderPayments': ANY_AUTHENTICATED,
  'Mutation.placeOrder': ANY_AUTHENTICATED,
  'Mutation.convertQuoteToOrder': ANY_AUTHENTICATED,
  'Mutation.reportPayment': ANY_AUTHENTICATED,
  'Query.orders': ['orders.order.read'],
  'Query.ordersCount': ['orders.order.read'],
  // Order building support (GC-06): the customer's own history and vehicles
  'Query.myPurchaseHistory': ANY_AUTHENTICATED,
  'Query.myVehicleParts': ANY_AUTHENTICATED,
  'Query.orderDraft': ANY_AUTHENTICATED,
  // Fulfillment (GC-07)
  'Query.ordersToDispatch': ['orders.dispatch.read'],
  'Mutation.markOrderSent': ['orders.dispatch.update'],
  'Mutation.markOrderDelivered': ['orders.dispatch.update'],
  // Order cancellation (GC-09): the customer their own order, the business any with a reason
  'Mutation.cancelMyOrder': ANY_AUTHENTICATED,
  'Mutation.cancelOrderByBusiness': ['orders.order.cancel'],

  // Official rate (GC-01); Query.currentRate is public
  'Query.rates': ['pricing.rate.read'],
  'Mutation.registerRate': ['pricing.rate.register'],
  'Mutation.syncBcvRate': ['pricing.rate.register'],
  'Mutation.updateRate': ['pricing.rate.update'],

  // Purchasing (SE-05)
  'Query.repositionSuggestions': ['purchasing.suggestion.read'],
  'Query.purchaseOrders': ['purchasing.order.read'],
  'Query.purchaseOrder': ['purchasing.order.read'],
  'Query.suppliers': ['purchasing.supplier.read'],
  'Mutation.issuePurchaseOrder': ['purchasing.order.create'],
  'Mutation.updateSupplierTerms': ['purchasing.supplier.update'],
  // Approval (SE-06); above PURCHASE_APPROVAL_LIMIT_USD the service also asks for purchasing.order.approve.unlimited
  'Query.pendingPurchaseOrders': ['purchasing.order.read'],
  'Mutation.approvePurchaseOrder': ['purchasing.order.approve'],
  'Mutation.rejectPurchaseOrder': ['purchasing.order.approve'],

  // Assistant review (SE-02); askAssistant and confirmAssistantCandidate are public
  'Query.assistantQueries': ['assistant.query.read'],

  // Receipts (SE-07)
  'Query.purchaseReceiptPreview': ['inventory.receipt.read'],
  'Query.stockPickings': ['inventory.receipt.read'],
  'Mutation.receivePurchase': ['inventory.receipt.create'],
  'Mutation.receiveReturn': ['inventory.receipt.create'],

  // Physical counts and adjustments (SE-08): approving is for a supervisor (GERENTE)
  'Query.inventoryCounts': ['inventory.count.read'],
  'Query.inventoryCountsCount': ['inventory.count.read'],
  'Query.inventoryCount': ['inventory.count.read'],
  'Mutation.submitInventoryCount': ['inventory.count.create'],
  'Mutation.approveInventoryAdjustment': ['inventory.adjustment.approve'],
  'Mutation.rejectInventoryAdjustment': ['inventory.adjustment.approve'],

  // Business parameters (PL-17)
  'Query.systemParameters': [P.security.systemParameter.read],
  'Query.systemParameter': [P.security.systemParameter.read],
  'Mutation.updateSystemParameter': [P.security.systemParameter.update],
  'Mutation.deleteRate': ['pricing.rate.delete'],

  // Price lists
  'Query.priceLists': [P.pricing.priceList.read],
  'Query.priceListsCount': [P.pricing.priceList.read],
  'Query.priceList': [P.pricing.priceList.read],
  'Mutation.createPriceList': [P.pricing.priceList.create],
  'Mutation.updatePriceList': [P.pricing.priceList.update],
  'Mutation.deletePriceList': [P.pricing.priceList.delete],

  // Price list rules
  'Query.priceListRules': [P.pricing.priceListRule.read],
  'Query.priceListRule': [P.pricing.priceListRule.read],
  'Mutation.createPriceListRule': [P.pricing.priceListRule.create],
  'Mutation.updatePriceListRule': [P.pricing.priceListRule.update],
  'Mutation.deletePriceListRule': [P.pricing.priceListRule.delete],

  // Offline sync queue (PL-01)
  'Mutation.syncOperations': ['sync.operation.submit'],
  'Query.syncOperations': ['sync.operation.read', 'sync.operation.submit'],
  'Query.syncOperation': ['sync.operation.read', 'sync.operation.submit'],
  'Mutation.resolveSyncOperation': ['sync.operation.review'],

  // Credit rules (AF-01)
  'Mutation.setCustomerCredit': ['credit.limit.update'],
  'Query.creditStatus': ['credit.status.read'],

  // Credit account & reported payments (AF-02): customers access only their own (enforced in the
  // service, like myOrders/reportPayment: customers have no role, someone else's order is NOT_FOUND);
  // staff listing and generated relation fields reaching Payment / PaymentPartial require payments.payment.read
  'Query.myCreditAccount': ANY_AUTHENTICATED,
  'Mutation.reportCreditPayment': ANY_AUTHENTICATED,
  'Query.myPayments': ANY_AUTHENTICATED,
  'Query.payments': ['payments.payment.read'],
  'Query.pendingPayments': ['payments.payment.verify', 'payments.payment.read'],
  'Mutation.verifyPayment': ['payments.payment.verify'],
  'Mutation.rejectPayment': ['payments.payment.reject'],
  // Customers extract their own receipts; payments.receipt.extract reaches any payment (service)
  'Mutation.extractReceipt': ANY_AUTHENTICATED,
  // What a customer may not read on their own payments (myPayments): the till session with its
  // closing authorization, the staff users, and the verifier's warnings (AF-02 RF-05, AF-04 RF-05)
  'Payment.posSession': [
    'payments.payment.read',
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'Payment.reportedByUser': ['payments.payment.read'],
  'Payment.verifiedByUser': ['payments.payment.read'],
  'Payment.duplicateReference': [
    'payments.payment.verify',
    'payments.payment.read',
  ],
  'Payment.aiDiscrepancies': [
    'payments.payment.verify',
    'payments.payment.read',
  ],
  'Partner.payments': ['payments.payment.read'],
  'User.paymentsAsReportedBy': ['payments.payment.read'],
  'User.paymentsAsVerifiedBy': ['payments.payment.read'],
  'PaymentMethod.payments': ['payments.payment.read'],
  'Currency.payments': ['payments.payment.read'],
  'Rate.payments': ['payments.payment.read'],
  'POSSession.payments': ['payments.payment.read'],
  'Sale.paymentPartials': ['payments.payment.read'],
  'Invoice.paymentPartials': ['payments.payment.read'],
  'Payment.paymentPartials': ['payments.payment.read'],

  // Cash closing (AF-05)
  'Mutation.startCashClosing': ['cashclosing.session.close'],
  'Mutation.confirmCashClosing': [
    'cashclosing.session.close',
    'cashclosing.difference.authorize',
  ],
  'Query.cashClosingReport': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  // POS terminals and their sessions (AF-05): cashiers list terminals and open their own session;
  // creating or changing a terminal is administrative
  'Query.posTerminals': [P.pos.pos.read, 'cashclosing.pos.manage'],
  'Mutation.createPos': ['cashclosing.pos.manage'],
  'Mutation.updatePos': ['cashclosing.pos.manage'],
  'Mutation.openPosSession': [P.pos.posSession.create],
  'Query.myOpenPosSession': [P.pos.posSession.create, P.pos.posSession.read],
  // A cashier (pos.posSession.read) lists only their own sessions; cashclosing.report.read lists all
  // (PosService.sessions)
  'Query.posSessions': [P.pos.posSession.read, 'cashclosing.report.read'],
  'Warehouse.poses': [
    P.pos.pos.read,
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'POS.posSessions': ['cashclosing.report.read', 'cashclosing.session.close'],
  'POSSession.posSessionLines': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'User.posSessionsAsCashier': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'User.posSessionsAsDifferenceAuthorizedBy': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'PaymentMethod.posSessionLines': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],
  'Currency.posSessionLines': [
    'cashclosing.report.read',
    'cashclosing.session.close',
  ],

  // Period reports & customer receipt (AF-06)
  'Query.purchasesReport': ['reports.purchases.read'],
  'Query.stockReport': ['reports.stock.read'],
  'Query.salesReport': ['reports.sales.read'],
  'Query.cashReport': ['reports.cash.read'],
  // The customer's own receipt (ownership checked in the service; someone else's sale is NOT_FOUND)
  'Query.myReceipt': ANY_AUTHENTICATED,
  // After-sales / warranty claims (SC-01, SC-02). A customer's own claims need only a token: the
  // service checks ownership and answers NOT_FOUND for someone else's.
  'Mutation.openWarrantyClaim': ANY_AUTHENTICATED,
  'Query.myWarrantyClaims': ANY_AUTHENTICATED,
  'Query.warrantyClaim': ANY_AUTHENTICATED,
  'Query.warrantyClaims': ['aftersales.claim.read'],
  'Mutation.receiveWarrantyItem': ['aftersales.claim.receive'],
  'Mutation.evaluateWarrantyClaim': ['aftersales.claim.evaluate'],
  'Mutation.resolveWarrantyClaim': ['aftersales.claim.resolve'],
  // Who evaluated is staff data: a customer reading their claim gets null here.
  'WarrantyClaim.evaluatedByUser': ['aftersales.claim.read'],

  // Customer profile & vehicles (SC-04): own profile and cars need only a token (ownership in the service)
  'Query.myProfile': ANY_AUTHENTICATED,
  'Query.customerProfile': ANY_AUTHENTICATED,
  'Mutation.saveMyCar': ANY_AUTHENTICATED,
  'Mutation.updateMyCar': ANY_AUTHENTICATED,
  'Mutation.deactivateMyCar': ANY_AUTHENTICATED,
  // Push notifications & staff inbox (PL-18: authenticated staff with at least one role; verified in service)
  'Mutation.registerDevice': ANY_AUTHENTICATED,
  'Mutation.unregisterDevice': ANY_AUTHENTICATED,
  'Query.myNotifications': ANY_AUTHENTICATED,
  'Query.unreadNotificationsCount': ANY_AUTHENTICATED,
  'Mutation.markNotificationRead': ANY_AUTHENTICATED,
  'Mutation.markAllNotificationsRead': ANY_AUTHENTICATED,
};
