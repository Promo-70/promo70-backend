import { Field, InputType, registerEnumType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

export enum WarrantyResolutionTypeEnum {
  CREDIT_NOTE = 'CREDIT_NOTE',
  REPLACEMENT = 'REPLACEMENT',
  REJECTED = 'REJECTED',
}

registerEnumType(WarrantyResolutionTypeEnum, {
  name: 'WarrantyResolutionType',
  description: 'Resolution decision for an evaluated warranty claim (SC-02)',
});

@InputType({
  description:
    'Opens a post-sale warranty/return claim linked to a confirmed sale line (SC-01)',
})
export class OpenWarrantyClaimInput {
  @Field(() => String, {
    nullable: true,
    description: 'Client-generated UUIDv7 idempotency key',
  })
  publicId?: string | null;

  @Field(() => String, { nullable: true })
  saleLinePublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Claimed quantity (> 0, up to 3 decimals; cannot exceed available line qty)',
  })
  claimedQty?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory customer-declared reason for the claim (RF-06)',
  })
  reason?: string | null;

  @Field(() => [String], {
    nullable: true,
    description: 'Optional list of http/https evidence photo URLs (max 10)',
  })
  evidenceUrls?: string[] | null;
}

@InputType({
  description:
    'Receives the claimed item into a CUSTODY stock location via INCOMING_RETURN picking (SC-02 RF-01)',
})
export class ReceiveWarrantyItemInput {
  @Field(() => String, {
    nullable: true,
    description: 'Public UUID of the warranty claim',
  })
  claimPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Client-generated UUIDv7 idempotency key for the StockPicking',
  })
  pickingPublicId?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Destination StockLocation ID (must be of type CUSTODY)',
  })
  destLocationId?: bigint | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Optional Lot ID of the returned part',
  })
  lotId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Units received now (> 0, up to 3 decimals). Default: every unit still pending. The claim moves to IN_CUSTODY once all claimed units are received',
  })
  qty?: string | null;
}

@InputType({
  description:
    'Records the verified technical cause of a warranty claim in custody without overwriting customerDeclaredReason (SC-02 RF-02)',
})
export class EvaluateWarrantyClaimInput {
  @Field(() => String, {
    nullable: true,
    description: 'Public UUID of the warranty claim',
  })
  claimPublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Verified technical cause determined by after-sales evaluation (RN-12)',
  })
  verifiedTechnicalCause?: string | null;
}

@InputType({
  description:
    'Resolves a warranty claim with CREDIT_NOTE, REPLACEMENT, or REJECTED (SC-02 RF-03..RF-05)',
})
export class ResolveWarrantyClaimInput {
  @Field(() => String, {
    nullable: true,
    description: 'Public UUID of the warranty claim',
  })
  claimPublicId?: string | null;

  @Field(() => WarrantyResolutionTypeEnum, {
    nullable: true,
    description: 'Resolution outcome (CREDIT_NOTE, REPLACEMENT, or REJECTED)',
  })
  resolutionType?: WarrantyResolutionTypeEnum | null;

  @Field(() => String, {
    nullable: true,
    description: 'Mandatory resolution notes / justification visible to the customer',
  })
  resolutionNotes?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Client-generated UUIDv7 idempotency key for the credit note (required when resolutionType is CREDIT_NOTE)',
  })
  creditNotePublicId?: string | null;
}
