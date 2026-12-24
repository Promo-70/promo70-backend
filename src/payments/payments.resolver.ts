import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import type { Payment as PaymentRow } from '../generated/prisma/client.js';
import { Payment } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import { PaymentsService } from './payments.service.js';
import {
  CreditOrder,
  ExtractReceiptInput,
  PaymentsFilterInput,
  ReceiptSuggestion,
  RejectPaymentInput,
  ReportCreditPaymentInput,
  VerifyPaymentInput,
} from './payments.types.js';
import { ReceiptExtractionService } from './receipt-extraction.service.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

@Resolver(() => Payment)
export class PaymentsResolver {
  constructor(
    private readonly service: PaymentsService,
    private readonly verification: PaymentVerificationService,
    private readonly extraction: ReceiptExtractionService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [CreditOrder], {
    description:
      'Confirmed credit orders of the signed-in customer with open balance and due date (AF-02)',
  })
  myCreditAccount(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.myCreditAccount(
      { actor: auditActor(user, ctx), partnerId: user.partnerId ?? null },
      skip,
      take,
    );
  }

  @Mutation(() => Payment, {
    description:
      'Reports a payment against a confirmed credit order; starts in REPORTED without reducing balances. Idempotent by publicId (AF-02)',
  })
  reportCreditPayment(
    @Args('input', { type: () => ReportCreditPaymentInput })
    input: ReportCreditPaymentInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.reportCreditPayment(input, {
      actor: auditActor(user, ctx),
      partnerId: user.partnerId ?? null,
    });
  }

  @Query(() => [Payment], {
    description:
      'Payments of the signed-in customer with status and rejection reason if rejected (AF-02)',
  })
  myPayments(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.myPayments(
      { actor: auditActor(user, ctx), partnerId: user.partnerId ?? null },
      skip,
      take,
    );
  }

  @Query(() => [Payment], {
    description: 'Staff listing of payments (requires payments.payment.read, AF-02)',
  })
  payments(
    @Args('filter', { type: () => PaymentsFilterInput, nullable: true })
    filter?: PaymentsFilterInput | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.listPayments(filter, skip, take);
  }

  @Query(() => [Payment], {
    description:
      'Queue of REPORTED payments waiting for finance verification (AF-03)',
  })
  pendingPayments(
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.verification.pendingPayments(skip, take);
  }

  @Mutation(() => Payment, {
    description:
      'Verifies a REPORTED payment, recalculates VES equivalent at paymentDate, creates PaymentPartial, and reduces Sale/Partner balances (AF-03)',
  })
  verifyPayment(
    @Args('input', { type: () => VerifyPaymentInput })
    input: VerifyPaymentInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.verification.verifyPayment(input, auditActor(user, ctx));
  }

  @Mutation(() => Payment, {
    description:
      'Rejects a REPORTED payment with a mandatory reason without changing balances (AF-03)',
  })
  rejectPayment(
    @Args('input', { type: () => RejectPaymentInput })
    input: RejectPaymentInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.verification.rejectPayment(input, auditActor(user, ctx));
  }

  @Mutation(() => ReceiptSuggestion, {
    description:
      'Extracts editable payment fields from a receipt image via AI gateway without altering status or balances (AF-04)',
  })
  async extractReceipt(
    @Args('input', { type: () => ExtractReceiptInput })
    input: ExtractReceiptInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ): Promise<ReceiptSuggestion> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    const canExtractAny = hasAnyPermission(granted, [
      'payments.receipt.extract',
    ]);
    return this.extraction.extractReceipt(input, {
      actor: auditActor(user, ctx),
      partnerId: user.partnerId ?? null,
      canExtractAny,
    });
  }

  @ResolveField(() => Boolean, {
    nullable: true,
    description:
      'Another non-rejected payment of the same method has this reference: a warning for the verifier, not a rejection (AF-02 RF-05). Staff only',
  })
  duplicateReference(@Parent() payment: PaymentRow): Promise<boolean> {
    return this.verification.duplicateReference(payment);
  }

  @ResolveField(() => [String], {
    nullable: true,
    description:
      'Fields whose final value differs from what the AI read on the receipt: amountOriginal, paymentDate, referenceNumber (AF-04 RF-05). Staff only',
  })
  aiDiscrepancies(@Parent() payment: PaymentRow): string[] {
    return this.verification.aiDiscrepancies(payment);
  }
}
