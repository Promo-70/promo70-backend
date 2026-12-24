import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, GraphQLISODateTime, Int, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { Invoice } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { ReportsService } from './reports.service.js';
import {
  CashReport,
  PeriodInput,
  PurchasesReport,
  SalesReport,
  StockReport,
} from './reports.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

@Resolver()
export class ReportsResolver {
  constructor(
    private readonly service: ReportsService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => PurchasesReport, {
    description:
      'Received/partially received purchases in the period with per-currency totals and paginated details (AF-06)',
  })
  async purchasesReport(
    @Args('period', { type: () => PeriodInput }) period: PeriodInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ): Promise<PurchasesReport> {
    const includeCost = await this.canReadCost(ctx, user);
    return this.service.purchasesReport(period, includeCost, skip, take);
  }

  @Query(() => StockReport, {
    description:
      'Inventory status as of a date with per-product quantities and optional cost valuation (requires pricing.cost.read, AF-06)',
  })
  async stockReport(
    @Args('asOf', { type: () => GraphQLISODateTime }) asOf: Date,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ): Promise<StockReport> {
    const includeCost = await this.canReadCost(ctx, user);
    return this.service.stockReport(asOf, includeCost, skip, take);
  }

  @Query(() => SalesReport, {
    description:
      'Confirmed sales in the period separated by currency using frozen operation rates, with cancelled sales kept separate (AF-06)',
  })
  salesReport(
    @Args('period', { type: () => PeriodInput }) period: PeriodInput,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ): Promise<SalesReport> {
    return this.service.salesReport(period, skip, take);
  }

  @Query(() => CashReport, {
    description:
      'Closed POS sessions in the period with expected, counted, and difference totals separated by currency (AF-06)',
  })
  cashReport(
    @Args('period', { type: () => PeriodInput }) period: PeriodInput,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ): Promise<CashReport> {
    return this.service.cashReport(period, skip, take);
  }

  @Query(() => Invoice, {
    description:
      "Returns the customer own FC receipt (Invoice) for a sale; someone else's sale answers NOT_FOUND (AF-06)",
  })
  myReceipt(
    @Args('salePublicId', { type: () => String }) salePublicId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.myReceipt(salePublicId, user.partnerId ?? null);
  }

  private async canReadCost(ctx: object, user: AuthUser): Promise<boolean> {
    const granted = await this.rbac.getPermissionsForContext(ctx, user);
    return hasAnyPermission(granted, ['pricing.cost.read']);
  }
}
