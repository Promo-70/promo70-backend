// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { UserCreateInput, UserUpdateInput, UserWhereInput } from '../inputs.js';
import { User, Partner, UserRole, SystemParameter, AuditLog, ImportBatch, UserDevice, NotificationLog, SyncQueueLog, Rate, TechnicalSource, ProductAlternateCode, ProductEquivalence, ProductCompatibility, ControlQuery, AssistantQuery, StockPicking, StockInventoryCount, Purchase, PriceList, PriceListRule, Promotion, Sale, Payment, POSSession, WarrantyClaim, ProcedureDocument, SupervisedPractice } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => User)
export class UserResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [User], { name: "users" })
  users(
    @Args('where', { type: () => UserWhereInput, nullable: true }) where?: UserWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("user", { where, skip, take });
  }

  @Query(() => Int, { name: "usersCount" })
  usersCount(@Args('where', { type: () => UserWhereInput, nullable: true }) where?: UserWhereInput) {
    return this.crud.count("user", where);
  }

  @Query(() => User, { name: "user", nullable: true })
  user(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("user", id);
  }

  @Mutation(() => User, { name: "createUser" })
  createUser(@Args('data', { type: () => UserCreateInput }) data: UserCreateInput) {
    return this.crud.create("user", data);
  }

  @Mutation(() => User, { name: "updateUser" })
  updateUser(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => UserUpdateInput }) data: UserUpdateInput,
  ) {
    return this.crud.update("user", id, data, true);
  }

  @Mutation(() => User, { name: "deleteUser" })
  deleteUser(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("user", id);
  }

  @ResolveField("partner", () => Partner, { nullable: true })
  partner(@Parent() parent: User) {
    return parent.partnerId == null ? null : this.crud.findById("partner", parent.partnerId);
  }

  @ResolveField("userRolesAsUser", () => [UserRole])
  userRolesAsUser(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("userRole", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("userRolesAsAssignedBy", () => [UserRole])
  userRolesAsAssignedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("userRole", { where: { assignedBy: parent.id }, skip, take });
  }

  @ResolveField("systemParameters", () => [SystemParameter])
  systemParameters(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("systemParameter", { where: { updatedBy: parent.id }, skip, take });
  }

  @ResolveField("auditLogs", () => [AuditLog])
  auditLogs(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("auditLog", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("importBatchesAsUploadedBy", () => [ImportBatch])
  importBatchesAsUploadedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("importBatch", { where: { uploadedBy: parent.id }, skip, take });
  }

  @ResolveField("importBatchesAsApprovedBy", () => [ImportBatch])
  importBatchesAsApprovedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("importBatch", { where: { approvedBy: parent.id }, skip, take });
  }

  @ResolveField("userDevices", () => [UserDevice])
  userDevices(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("userDevice", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("notificationLogs", () => [NotificationLog])
  notificationLogs(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("notificationLog", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("syncQueueLogsAsUser", () => [SyncQueueLog])
  syncQueueLogsAsUser(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("syncQueueLog", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("syncQueueLogsAsReviewedBy", () => [SyncQueueLog])
  syncQueueLogsAsReviewedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("syncQueueLog", { where: { reviewedBy: parent.id }, skip, take });
  }

  @ResolveField("rates", () => [Rate])
  rates(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rate", { where: { registeredBy: parent.id }, skip, take });
  }

  @ResolveField("technicalSourcesAsPublishedBy", () => [TechnicalSource])
  technicalSourcesAsPublishedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("technicalSource", { where: { publishedBy: parent.id }, skip, take });
  }

  @ResolveField("technicalSourcesAsUploadedBy", () => [TechnicalSource])
  technicalSourcesAsUploadedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("technicalSource", { where: { uploadedBy: parent.id }, skip, take });
  }

  @ResolveField("productAlternateCodes", () => [ProductAlternateCode])
  productAlternateCodes(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productAlternateCode", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("productEquivalences", () => [ProductEquivalence])
  productEquivalences(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productEquivalence", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("productCompatibilities", () => [ProductCompatibility])
  productCompatibilities(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCompatibility", { where: { verifiedBy: parent.id }, skip, take });
  }

  @ResolveField("controlQueries", () => [ControlQuery])
  controlQueries(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQuery", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("assistantQueries", () => [AssistantQuery])
  assistantQueries(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("assistantQuery", { where: { userId: parent.id }, skip, take });
  }

  @ResolveField("stockPickingsAsCreatedBy", () => [StockPicking])
  stockPickingsAsCreatedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("stockPickingsAsApprovedBy", () => [StockPicking])
  stockPickingsAsApprovedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { approvedBy: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountsAsCountedBy", () => [StockInventoryCount])
  stockInventoryCountsAsCountedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCount", { where: { countedBy: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountsAsReviewedBy", () => [StockInventoryCount])
  stockInventoryCountsAsReviewedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCount", { where: { reviewedBy: parent.id }, skip, take });
  }

  @ResolveField("purchasesAsCreatedBy", () => [Purchase])
  purchasesAsCreatedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("purchasesAsReviewedBy", () => [Purchase])
  purchasesAsReviewedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where: { reviewedBy: parent.id }, skip, take });
  }

  @ResolveField("priceLists", () => [PriceList])
  priceLists(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("priceList", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("priceListRules", () => [PriceListRule])
  priceListRules(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("priceListRule", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("promotions", () => [Promotion])
  promotions(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("promotion", { where: { createdBy: parent.id }, skip, take });
  }

  @ResolveField("salesAsSeller", () => [Sale])
  salesAsSeller(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { sellerId: parent.id }, skip, take });
  }

  @ResolveField("salesAsCreditOverrideBy", () => [Sale])
  salesAsCreditOverrideBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { creditOverrideBy: parent.id }, skip, take });
  }

  @ResolveField("salesAsCancelledBy", () => [Sale])
  salesAsCancelledBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { cancelledBy: parent.id }, skip, take });
  }

  @ResolveField("salesAsSentBy", () => [Sale])
  salesAsSentBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { sentBy: parent.id }, skip, take });
  }

  @ResolveField("salesAsDeliveredBy", () => [Sale])
  salesAsDeliveredBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { deliveredBy: parent.id }, skip, take });
  }

  @ResolveField("paymentsAsReportedBy", () => [Payment])
  paymentsAsReportedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { reportedBy: parent.id }, skip, take });
  }

  @ResolveField("paymentsAsVerifiedBy", () => [Payment])
  paymentsAsVerifiedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { verifiedBy: parent.id }, skip, take });
  }

  @ResolveField("posSessionsAsCashier", () => [POSSession])
  posSessionsAsCashier(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSession", { where: { cashierId: parent.id }, skip, take });
  }

  @ResolveField("posSessionsAsDifferenceAuthorizedBy", () => [POSSession])
  posSessionsAsDifferenceAuthorizedBy(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSession", { where: { differenceAuthorizedBy: parent.id }, skip, take });
  }

  @ResolveField("warrantyClaims", () => [WarrantyClaim])
  warrantyClaims(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where: { evaluatedBy: parent.id }, skip, take });
  }

  @ResolveField("procedureDocuments", () => [ProcedureDocument])
  procedureDocuments(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("procedureDocument", { where: { publishedBy: parent.id }, skip, take });
  }

  @ResolveField("supervisedPracticesAsTraineeUser", () => [SupervisedPractice])
  supervisedPracticesAsTraineeUser(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("supervisedPractice", { where: { traineeUserId: parent.id }, skip, take });
  }

  @ResolveField("supervisedPracticesAsSupervisorUser", () => [SupervisedPractice])
  supervisedPracticesAsSupervisorUser(
    @Parent() parent: User,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("supervisedPractice", { where: { supervisorUserId: parent.id }, skip, take });
  }
}
