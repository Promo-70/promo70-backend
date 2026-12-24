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

  @Field(() => String, { description: 'Currency the purchase was agreed in' })
  currencyCode!: string;

  @Field(() => PurchaseStatus)
  status!: PurchaseStatus;

  @Field(() => DecimalScalar, {
    nullable: true,
    description:
      'Value received in the period (done qty x line unit value) in the purchase currency (VES at the frozen purchase rate); only with pricing.cost.read',
  })
  amount?: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description:
      'USD value of the goods received in the period; only with pricing.cost.read',
  })
  totalUsd?: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description:
      'USD total of the whole purchase order, received or not (reference only, never summed); only with pricing.cost.read',
  })
  orderTotalUsd?: string | null;

  @Field(() => GraphQLISODateTime, {
    description: 'Last receipt of the purchase completed in the period',
  })
  receivedAt!: Date;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}

@ObjectType({
  description: 'Received purchases of one supplier in one currency (AF-06 RF-03)',
})
export class PurchaseSupplierTotal {
  @Field(() => String)
  supplierName!: string;

  @Field(() => String)
  currencyCode!: string;

  @Field(() => DecimalScalar)
  amount!: string;

  @Field(() => Int)
  count!: number;
}

@ObjectType({
  description:
    'Purchases received in the period: those with an INCOMING_PURCHASE receipt completed in it. Amounts are the value received in the period only, so a purchase received over several periods is counted once per receipt (AF-06)',
})
export class PurchasesReport {
  @Field(() => [CurrencyTotal], {
    description:
      'Value received in the period, in the currency each purchase was agreed in (USD purchases in USD, VES purchases in VES at their frozen rate); never added across currencies. Only with pricing.cost.read',
  })
  totals!: CurrencyTotal[];

  @Field(() => [CurrencyTotal], {
    description:
      'USD equivalent of the value received in the period (a single USD entry). Only with pricing.cost.read',
  })
  usdEquivalentTotals!: CurrencyTotal[];

  @Field(() => [PurchaseSupplierTotal], {
    description: 'Totals by supplier and currency. Only with pricing.cost.read',
  })
  bySupplier!: PurchaseSupplierTotal[];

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

@ObjectType({
  description:
    'Stock as of a date: current quantities minus the stock moves completed after it; reserved units as of the date come from the reservations active then. Valued at the current product cost (Product.costUsd, weighted average; the model keeps no cost history) (AF-06)',
})
export class StockReport {
  @Field(() => GraphQLISODateTime)
  asOf!: Date;

  @Field(() => [CurrencyTotal], {
    description:
      'USD valuation of the available units as of the date at the current cost (only with pricing.cost.read)',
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

@ObjectType({
  description: 'Sales of one channel and status in one currency (AF-06 RF-03)',
})
export class SalesBreakdownItem {
  @Field(() => SalesChannel)
  channel!: SalesChannel;

  @Field(() => SaleStatus)
  status!: SaleStatus;

  @Field(() => String)
  currencyCode!: string;

  @Field(() => DecimalScalar, {
    description: 'Sum of the frozen totals of the operations (totalUsd or totalVes)',
  })
  amount!: string;

  @Field(() => Int)
  count!: number;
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

  @Field(() => [SalesBreakdownItem], {
    description:
      'Confirmed and cancelled sales of the period by channel, status and currency (never added across currencies)',
  })
  breakdown!: SalesBreakdownItem[];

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
