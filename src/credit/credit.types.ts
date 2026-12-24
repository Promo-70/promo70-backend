import {
  Field,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { DecimalScalar } from '../graphql/scalars.js';

export enum CreditOverrideDecision {
  EXTEND = 'EXTEND',
  REJECT = 'REJECT',
}

registerEnumType(CreditOverrideDecision, {
  name: 'CreditOverrideDecision',
  description:
    'Decision taken when a credit sale exceeds the customer credit limit (AF-01)',
});

@InputType({
  description:
    'Assigns or updates a customer credit limit and payment term with audit reason (AF-01)',
})
export class SetCustomerCreditInput {
  @Field(() => String, { nullable: true })
  partnerPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Non-negative USD amount (0 = no credit), up to 2 decimals',
  })
  creditLimitUsd?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Public UUID of the active PaymentTerm to assign; omit to keep current or null to clear',
  })
  paymentTermPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory reason recorded in AuditLog (RN-18)',
  })
  reason?: string | null;
}

@InputType({
  description:
    'Explicit override decision when confirming a credit sale above the limit (AF-01)',
})
export class CreditOverrideInput {
  @Field(() => CreditOverrideDecision)
  decision!: CreditOverrideDecision;

  @Field(() => String, {
    nullable: true,
    description:
      'Optional new credit limit in USD when decision = EXTEND (must cover balance + sale total; defaults to projected total)',
  })
  newLimitUsd?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory reason recorded on Sale and AuditLog (RN-18)',
  })
  reason?: string | null;
}

@ObjectType({ description: 'Summary of the customer active payment term (AF-01)' })
export class CreditPaymentTermSummary {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => Int, {
    description: 'Maximum daysDue across the term lines (determines dueDate)',
  })
  maxDaysDue!: number;
}

@ObjectType({
  description:
    'Current credit limit, open balance, available credit, and payment term of a customer (AF-01)',
})
export class CustomerCreditStatus {
  @Field(() => String)
  partnerPublicId!: string;

  @Field(() => DecimalScalar)
  creditLimitUsd!: string;

  @Field(() => DecimalScalar)
  currentBalanceUsd!: string;

  @Field(() => DecimalScalar)
  availableCreditUsd!: string;

  @Field(() => CreditPaymentTermSummary, { nullable: true })
  paymentTerm?: CreditPaymentTermSummary | null;
}
