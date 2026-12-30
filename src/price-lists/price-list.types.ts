import { Field, GraphQLISODateTime, InputType, ObjectType } from '@nestjs/graphql';
import { PriceList } from '../graphql/generated/models.js';
import { CustomerCategory } from '../graphql/generated/enums.js';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the services, so a missing value
// answers VAL-001 with the field name.

@InputType()
export class PriceListCreateInput {
  @Field(() => String, { nullable: true, description: 'Unique, up to 30 characters: letters, digits, _ or -. Stored uppercased, e.g. TALLER' })
  code?: string | null;

  @Field(() => String, { nullable: true, description: 'Up to 150 characters' })
  name?: string | null;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description: 'General adjustment over Product.priceUsd, 2 decimals, above -100: -10 = 10 % off, 15 = 15 % surcharge. Default 0',
  })
  defaultAdjustmentPct?: string | null;

  @Field(() => CustomerCategory, { nullable: true, description: 'Makes it the default list of that customer category (one list per category)' })
  customerCategory?: CustomerCategory | null;

  @Field(() => GraphQLISODateTime, { nullable: true, description: 'Start of validity; empty = always' })
  validFrom?: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true, description: 'End of validity, after validFrom; empty = no end' })
  validTo?: Date | null;

  @Field(() => Boolean, { nullable: true, description: 'Default true' })
  isActive?: boolean | null;

  @Field(() => [CustomerCategory], {
    nullable: true,
    description:
      'Customer categories the list is allowed for: it can be chosen on their sales (sales.priceList.override) and becomes their default when they have no assigned or category list. The customerCategory list is always allowed for that category. On update, the list sent replaces the previous one; null or [] clears it',
  })
  allowedCustomerCategories?: CustomerCategory[] | null;
}

@InputType({ description: 'Only the fields sent change; null clears an optional field' })
export class PriceListUpdateInput extends PriceListCreateInput {}

@ObjectType({ description: 'A price list a sale for the customer can use' })
export class CustomerPriceListOption {
  @Field(() => PriceList)
  priceList!: PriceList;

  @Field(() => Boolean, { description: "The list the customer's sales use when none is chosen" })
  isDefault!: boolean;
}

@InputType()
export class PriceListFilter {
  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;

  @Field(() => CustomerCategory, { nullable: true })
  customerCategory?: CustomerCategory | null;

  @Field(() => String, { nullable: true, description: 'Part of the code or the name, any case' })
  search?: string | null;
}

@InputType({ description: 'Exactly one target (productId or productCategoryId) and exactly one price (fixedPriceUsd or adjustmentPct)' })
export class PriceListRuleCreateInput {
  @Field(() => BigIntScalar, { nullable: true })
  priceListId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Exception for one product' })
  productId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Exception for a category and its subcategories' })
  productCategoryId?: bigint | null;

  @Field(() => DecimalScalar, { nullable: true, description: 'Minimum quantity for the rule, above 0, 3 decimals. Default 1' })
  minQty?: string | null;

  @Field(() => DecimalScalar, { nullable: true, description: 'Exact price in USD, 2 decimals, not negative' })
  fixedPriceUsd?: string | null;

  @Field(() => DecimalScalar, { nullable: true, description: 'Adjustment over Product.priceUsd, above -100; replaces the list adjustment' })
  adjustmentPct?: string | null;
}

@InputType({
  description: 'Sending fixedPriceUsd or adjustmentPct switches the rule to that kind of price. To change the target, delete the rule and create another',
})
export class PriceListRuleUpdateInput {
  @Field(() => DecimalScalar, { nullable: true })
  minQty?: string | null;

  @Field(() => DecimalScalar, { nullable: true })
  fixedPriceUsd?: string | null;

  @Field(() => DecimalScalar, { nullable: true })
  adjustmentPct?: string | null;
}

@InputType()
export class PriceListRuleFilter {
  @Field(() => BigIntScalar, { nullable: true })
  productId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true })
  productCategoryId?: bigint | null;
}
