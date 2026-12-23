import { Field, InputType } from '@nestjs/graphql';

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
