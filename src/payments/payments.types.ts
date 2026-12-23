import { Field, GraphQLISODateTime, InputType, ObjectType } from '@nestjs/graphql';
import { PaymentStatus } from '../graphql/generated/enums.js';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

@ObjectType({
  description:
    'Customer credit order with total, verified paid amount, open balance, due date, and overdue flag (AF-02)',
})
export class CreditOrder {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  orderNumber!: string;

  @Field(() => DecimalScalar)
  totalUsd!: string;

  @Field(() => DecimalScalar, {
    description: 'Verified paid amount (totalUsd - balanceDueUsd)',
  })
  verifiedPaidUsd!: string;

  @Field(() => DecimalScalar)
  balanceDueUsd!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  dueDate?: Date | null;

  @Field(() => Boolean)
  isOverdue!: boolean;

  @Field(() => GraphQLISODateTime, { nullable: true })
  confirmedAt?: Date | null;
}

@InputType({
  description:
    'Customer-reported payment against an open credit order; created in REPORTED status without changing balances (AF-02)',
})
export class ReportCreditPaymentInput {
  @Field(() => String, {
    nullable: true,
    description: 'Client-generated UUIDv7 idempotency key',
  })
  publicId?: string | null;

  @Field(() => String, { nullable: true })
  salePublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Active PaymentMethod.code (e.g. ZELLE, PAGO_MOVIL, CASH_USD)',
  })
  paymentMethodCode?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Amount in the payment method currency, > 0, up to 2 decimals',
  })
  amountOriginal?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Required when paymentMethod.requiresReference is true (RN-06)',
  })
  referenceNumber?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory payment description reported by customer (RF-07.3)',
  })
  description?: string | null;

  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Date/time of the payment (used to resolve official rate via RateService.at)',
  })
  paymentDate?: Date | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional receipt image URL (http or https)',
  })
  receiptImageUrl?: string | null;
}

@InputType({ description: 'Filters for staff listing of payments (AF-02)' })
export class PaymentsFilterInput {
  @Field(() => PaymentStatus, { nullable: true })
  status?: PaymentStatus | null;

  @Field(() => BigIntScalar, { nullable: true })
  partnerId?: bigint | null;
}

@InputType({
  description:
    'Verifies a REPORTED payment and applies its USD equivalent to a confirmed credit order (AF-03)',
})
export class VerifyPaymentInput {
  @Field(() => String, { nullable: true })
  paymentPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Public UUID of the credit Sale to apply the payment to (optional if a PaymentPartial already links the payment)',
  })
  salePublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional verification note recorded in AuditLog (RN-18)',
  })
  reason?: string | null;
}

@InputType({
  description:
    'Rejects a REPORTED payment with a mandatory reason; balances remain unchanged (AF-03)',
})
export class RejectPaymentInput {
  @Field(() => String, { nullable: true })
  paymentPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory rejection reason shown to the customer and audited (RF-05)',
  })
  reason?: string | null;
}
