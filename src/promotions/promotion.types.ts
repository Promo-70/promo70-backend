import {
  Field,
  GraphQLISODateTime,
  InputType,
  ObjectType,
} from '@nestjs/graphql';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

@ObjectType({
  description:
    'Public product summary exposed inside active web promotions (SC-03)',
})
export class PublicPromotionProduct {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String)
  oemCode!: string;

  @Field(() => String)
  manufacturerName!: string;

  @Field(() => String)
  categoryName!: string;
}

@ObjectType({
  description:
    'Active promotional product line with USD/VES price and discount (SC-03)',
})
export class ActivePromotionLine {
  @Field(() => String)
  publicId!: string;

  @Field(() => PublicPromotionProduct)
  product!: PublicPromotionProduct;

  @Field(() => DecimalScalar)
  originalPriceUsd!: string;

  @Field(() => DecimalScalar)
  promotionalPriceUsd!: string;

  @Field(() => DecimalScalar, {
    nullable: true,
    description: 'Promotional price in VES; null if no official rate exists',
  })
  promotionalPriceVes?: string | null;

  @Field(() => DecimalScalar)
  discountPercentage!: string;

  @Field(() => DecimalScalar, { nullable: true })
  rateValue?: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  rateDate?: Date | null;
}

@ObjectType({
  description:
    'Currently active promotion shown on the public web catalog (SC-03)',
})
export class ActivePromotion {
  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime)
  startDate!: Date;

  @Field(() => GraphQLISODateTime)
  endDate!: Date;

  @Field(() => [ActivePromotionLine])
  lines!: ActivePromotionLine[];
}

@ObjectType({ description: 'Promotion line for backoffice management (SC-03)' })
export class AdminPromotionLine {
  @Field(() => BigIntScalar)
  id!: bigint;

  @Field(() => String)
  publicId!: string;

  @Field(() => BigIntScalar)
  productId!: bigint;

  @Field(() => String)
  productName!: string;

  @Field(() => String)
  oemCode!: string;

  @Field(() => DecimalScalar, { nullable: true })
  originalPriceUsd?: string | null;

  @Field(() => DecimalScalar)
  promotionalPriceUsd!: string;

  @Field(() => DecimalScalar, { nullable: true })
  discountPercentage?: string | null;
}

@ObjectType({
  description: 'Promotion record for backoffice management (SC-03)',
})
export class AdminPromotion {
  @Field(() => BigIntScalar)
  id!: bigint;

  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => GraphQLISODateTime)
  startDate!: Date;

  @Field(() => GraphQLISODateTime)
  endDate!: Date;

  @Field(() => Boolean)
  isActive!: boolean;

  @Field(() => BigIntScalar)
  createdBy!: bigint;

  @Field(() => [AdminPromotionLine])
  lines!: AdminPromotionLine[];
}

@ObjectType({
  description:
    'Public business contact details from SystemParameter BUSINESS_CONTACT_INFO (SC-03)',
})
export class BusinessContact {
  @Field(() => String)
  phone!: string;

  @Field(() => String)
  email!: string;

  @Field(() => String)
  address!: string;
}

@ObjectType({
  description:
    'Authenticated customer marketing contact consent status (SC-03)',
})
export class MarketingConsentStatus {
  @Field(() => Boolean)
  acceptsMarketingContact!: boolean;

  @Field(() => GraphQLISODateTime, { nullable: true })
  updatedAt?: Date | null;
}

@InputType()
export class CreatePromotionInput {
  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => String, {
    description:
      'ISO date-time with offset, or YYYY-MM-DD (start of day in Caracas)',
  })
  startDate!: string;

  @Field(() => String, {
    description:
      'ISO date-time with offset, or YYYY-MM-DD (end of day in Caracas)',
  })
  endDate!: string;

  @Field(() => Boolean, { nullable: true, defaultValue: true })
  isActive?: boolean | null;
}

@InputType()
export class UpdatePromotionInput {
  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'ISO date-time with offset, or YYYY-MM-DD (start of day in Caracas)',
  })
  startDate?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'ISO date-time with offset, or YYYY-MM-DD (end of day in Caracas)',
  })
  endDate?: string | null;

  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;
}

@InputType()
export class AddPromotionLineInput {
  @Field(() => BigIntScalar)
  productId!: bigint;

  @Field(() => DecimalScalar, {
    description:
      'Promotional USD price (2 decimals, lower than product priceUsd)',
  })
  promotionalPriceUsd!: string;
}

@InputType()
export class UpdatePromotionLineInput {
  @Field(() => DecimalScalar, {
    description:
      'Updated promotional USD price (2 decimals, lower than product priceUsd)',
  })
  promotionalPriceUsd!: string;
}
