import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
} from '@nestjs/graphql';
import {
  POSSessionStatus,
  PurchaseStatus,
  SalesChannel,
  SaleStatus,
} from '../graphql/generated/enums.js';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';
import { CashClosingReportLine } from '../cash-closing/cash-closing.types.js';

@InputType({ description: 'Inclusive date range for administrative period reports (AF-06)' })
export class PeriodInput {
  @Field(() => GraphQLISODateTime)
  from!: Date;

  @Field(() => GraphQLISODateTime)
  to!: Date;
}

@ObjectType({
  description:
    'Aggregated amount for a single currency; USD and VES are never summed together (AF-06)',
})
export class CurrencyTotal {
  @Field(() => String)
  currencyCode!: string;

  @Field(() => DecimalScalar)
  amount!: string;
}

// ---- Purchases report ----

@ObjectType()
export class PurchaseReportItem {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  orderNumber!: string;

  @Field(() => String)
  supplierName!: string;

  @Field(() => String)
  currencyCode!: string;

  @Field(() => PurchaseStatus)
  status!: PurchaseStatus;

  @Field(() => DecimalScalar, { nullable: true })
  totalUsd?: string | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}

@ObjectType()
export class PurchasesReport {
  @Field(() => [CurrencyTotal])
  totals!: CurrencyTotal[];

  @Field(() => Int)
  totalCount!: number;

  @Field(() => [PurchaseReportItem])
  details!: PurchaseReportItem[];
}

// ---- Stock report ----

@ObjectType()
export class StockReportItem {
  @Field(() => String)
  productPublicId!: string;

  @Field(() => String)
  internalSku!: string;

  @Field(() => String)
  name!: string;

  @Field(() => DecimalScalar)
  qtyAvailable!: string;

  @Field(() => DecimalScalar)
  qtyReserved!: string;

  @Field(() => DecimalScalar)
  qtyInCustody!: string;

  @Field(() => DecimalScalar)
  qtyDamaged!: string;

  @Field(() => DecimalScalar, {
    nullable: true,
    description: 'Populated only when caller has pricing.cost.read (RN-19)',
  })
  unitCostUsd?: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description: 'qtyAvailable * unitCostUsd; populated only with pricing.cost.read (RN-19)',
  })
  valuationUsd?: string | null;
}

@ObjectType()
export class StockReport {
  @Field(() => GraphQLISODateTime)
  asOf!: Date;

  @Field(() => [CurrencyTotal], {
    description: 'USD inventory valuation (only populated when caller has pricing.cost.read)',
  })
  totals!: CurrencyTotal[];

  @Field(() => Int)
  totalCount!: number;

  @Field(() => [StockReportItem])
  details!: StockReportItem[];
}

// ---- Sales report ----

@ObjectType()
export class SaleReportItem {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  orderNumber!: string;

  @Field(() => SalesChannel)
  channel!: SalesChannel;

  @Field(() => SaleStatus)
  status!: SaleStatus;

  @Field(() => DecimalScalar)
  totalUsd!: string;

  @Field(() => DecimalScalar)
  totalVes!: string;

  @Field(() => DecimalScalar, {
    description: 'Frozen exchange rate from the operation itself (RF-04)',
  })
  exchangeRateVes!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  confirmedAt?: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  cancelledAt?: Date | null;

  @Field(() => Int)
  creditNoteCount!: number;
}

@ObjectType()
export class SalesReport {
  @Field(() => [CurrencyTotal], {
    description: 'Totals of CONFIRMED sales in the period, separated by currency',
  })
  totals!: CurrencyTotal[];

  @Field(() => [CurrencyTotal], {
    description: 'Totals of CANCELLED sales in the period, kept separate from confirmed totals (RF-03)',
  })
  cancelledTotals!: CurrencyTotal[];

  @Field(() => Int)
  totalCount!: number;

  @Field(() => [SaleReportItem])
  details!: SaleReportItem[];
}

// ---- Cash report ----

@ObjectType()
export class CashReportItem {
  @Field(() => String)
  posSessionPublicId!: string;

  @Field(() => String)
  posCode!: string;

  @Field(() => POSSessionStatus)
  status!: POSSessionStatus;

  @Field(() => GraphQLISODateTime, { nullable: true })
  closedAt?: Date | null;

  @Field(() => BigIntScalar, { nullable: true })
  differenceAuthorizedBy?: bigint | null;

  @Field(() => String, { nullable: true })
  differenceAuthorizationReason?: string | null;

  @Field(() => [CashClosingReportLine])
  lines!: CashClosingReportLine[];
}

@ObjectType()
export class CashReport {
  @Field(() => [CurrencyTotal], {
    description: 'Total counted amounts across closed sessions in the period, separated by currency',
  })
  totals!: CurrencyTotal[];

  @Field(() => [CurrencyTotal], {
    description: 'Total expected amounts across closed sessions in the period, separated by currency',
  })
  expectedTotals!: CurrencyTotal[];

  @Field(() => [CurrencyTotal], {
    description: 'Net differences (counted - expected) across closed sessions, separated by currency',
  })
  differenceTotals!: CurrencyTotal[];

  @Field(() => Int)
  totalCount!: number;

  @Field(() => [CashReportItem])
  details!: CashReportItem[];
}
