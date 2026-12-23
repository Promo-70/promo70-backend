import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
} from '@nestjs/graphql';
import { POSSessionStatus } from '../graphql/generated/enums.js';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

@ObjectType({
  description:
    'Expected amount for one (paymentMethod, currency) combination; USD and VES are never summed together (AF-05 RN-20)',
})
export class CashClosingExpectedLine {
  @Field(() => String)
  paymentMethodCode!: string;

  @Field(() => String)
  paymentMethodName!: string;

  @Field(() => String)
  currencyCode!: string;

  @Field(() => DecimalScalar)
  expectedAmount!: string;
}

@ObjectType({
  description:
    'Preview returned when starting a cash closing (session moved to CLOSING_CONTROL, AF-05)',
})
export class CashClosingPreview {
  @Field(() => String)
  posSessionPublicId!: string;

  @Field(() => POSSessionStatus)
  status!: POSSessionStatus;

  @Field(() => Int, {
    description:
      'Number of REPORTED (unverified) payments linked to this session; they are excluded from expectedAmount (RF-08)',
  })
  pendingPaymentsCount!: number;

  @Field(() => [CashClosingExpectedLine])
  lines!: CashClosingExpectedLine[];
}

@InputType({
  description:
    'Cashier-declared counted amount for one payment method and currency (AF-05)',
})
export class CashClosingLineInput {
  @Field(() => String, { nullable: true })
  paymentMethodCode?: string | null;

  @Field(() => String, { nullable: true })
  currencyCode?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Non-negative amount in the line currency, up to 2 decimals',
  })
  countedAmount?: string | null;
}

@InputType({
  description:
    'Management authorization when any line difference exceeds its currency tolerance (AF-05)',
})
export class CashClosingAuthorizationInput {
  @Field(() => String, {
    nullable: true,
    description: 'Mandatory reason recorded on POSSession and AuditLog (RN-18)',
  })
  reason?: string | null;
}

@InputType({
  description:
    'Confirms a cash closing from CLOSING_CONTROL with declared counted amounts per method and currency (AF-05)',
})
export class ConfirmCashClosingInput {
  @Field(() => String, { nullable: true })
  posSessionPublicId?: string | null;

  @Field(() => [CashClosingLineInput], { nullable: true })
  lines?: CashClosingLineInput[] | null;

  @Field(() => CashClosingAuthorizationInput, { nullable: true })
  authorization?: CashClosingAuthorizationInput | null;
}

@ObjectType({
  description:
    'Closed line summary with expected, counted, and difference (counted - expected) per method and currency (AF-05)',
})
export class CashClosingReportLine {
  @Field(() => String)
  paymentMethodCode!: string;

  @Field(() => String)
  paymentMethodName!: string;

  @Field(() => String)
  currencyCode!: string;

  @Field(() => DecimalScalar)
  expectedAmount!: string;

  @Field(() => DecimalScalar)
  countedAmount!: string;

  @Field(() => DecimalScalar, {
    description: 'countedAmount - expectedAmount (positive = surplus, negative = shortage)',
  })
  differenceAmount!: string;
}

@ObjectType({
  description:
    'Full cash closing report per currency and payment method with authorization details (AF-05)',
})
export class CashClosingReport {
  @Field(() => String)
  posSessionPublicId!: string;

  @Field(() => String)
  posCode!: string;

  @Field(() => POSSessionStatus)
  status!: POSSessionStatus;

  @Field(() => BigIntScalar)
  cashierId!: bigint;

  @Field(() => GraphQLISODateTime)
  openedAt!: Date;

  @Field(() => GraphQLISODateTime, { nullable: true })
  closedAt?: Date | null;

  @Field(() => BigIntScalar, { nullable: true })
  differenceAuthorizedBy?: bigint | null;

  @Field(() => String, { nullable: true })
  differenceAuthorizationReason?: string | null;

  @Field(() => [CashClosingReportLine])
  lines!: CashClosingReportLine[];
}
