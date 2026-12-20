import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
  createUnionType,
  registerEnumType,
} from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

// Public search types (SE-01). Only fields visitors may see (RN-19):
// no cost, margins, location, quantities or internal product ids.

export enum Availability {
  AVAILABLE = 'AVAILABLE',
  OUT_OF_STOCK = 'OUT_OF_STOCK',
}
registerEnumType(Availability, {
  name: 'Availability',
  description: 'In stock or out of stock; the quantity is not exposed',
});

export enum CompatibilityLevel {
  VEHICLE = 'VEHICLE',
  ENGINE = 'ENGINE',
  UNIVERSAL = 'UNIVERSAL',
}
registerEnumType(CompatibilityLevel, {
  name: 'CompatibilityLevel',
  description:
    'VEHICLE: fits that variant; ENGINE: fits its engine; UNIVERSAL: fits any vehicle',
});

export enum VariantKind {
  VEHICLE = 'VEHICLE',
  TECHNICAL = 'TECHNICAL',
}
registerEnumType(VariantKind, {
  name: 'VariantKind',
  description:
    'VEHICLE: engine/trim of the vehicle; TECHNICAL: determinant variable of the category (RN-01)',
});

@ObjectType({
  description:
    'Public price. Without a registered price: quoteRequired = true (request a quote)',
})
export class PublicPrice {
  @Field(() => DecimalScalar, { nullable: true })
  usd: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description: 'USD × current rate; null when no rate is registered',
  })
  ves: string | null;

  @Field(() => DecimalScalar, {
    nullable: true,
    description:
      'Bolivars per dollar used for ves; a sale freezes it in Sale.exchange_rate_ves',
  })
  rateValue: string | null;

  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Effective date of the rate used',
  })
  rateDate: Date | null;

  @Field()
  quoteRequired: boolean;

  @Field(() => String, {
    nullable: true,
    description: 'Text asking to request a quote when there is no price',
  })
  quoteMessage: string | null;
}

@ObjectType()
export class PublicCategory {
  @Field()
  name: string;

  @Field()
  slug: string;
}

@ObjectType()
export class TechnicalSourceRef {
  @Field()
  title: string;

  @Field()
  version: string;
}

@ObjectType()
export class PublicCompatibility {
  @Field(() => CompatibilityLevel)
  level: CompatibilityLevel;

  @Field(() => String, {
    nullable: true,
    description: 'Value of the determinant variable (a database value)',
  })
  determinantValue: string | null;

  @Field(() => [TechnicalSourceRef], {
    description: 'Technical sources backing the compatibility',
  })
  sources: TechnicalSourceRef[];
}

@ObjectType({ description: 'Public summary of a part (equivalences)' })
export class PublicProductSummary {
  @Field({ description: 'Public identifier (UUID)' })
  id: string;

  @Field()
  oemCode: string;

  @Field()
  name: string;

  @Field()
  manufacturerBrand: string;

  @Field(() => Availability)
  availability: Availability;

  @Field(() => PublicPrice)
  price: PublicPrice;
}

@ObjectType({ description: 'Part with the fields visible to the public' })
export class PublicProduct extends PublicProductSummary {
  @Field(() => String, { nullable: true })
  description: string | null;

  @Field(() => PublicCategory)
  category: PublicCategory;

  @Field(() => [String], { description: 'Authorized alternate codes' })
  alternateCodes: string[];

  @Field(() => GraphQLJSON, { nullable: true })
  technicalSpecs: unknown;

  @Field(() => [PublicProductSummary], {
    description: 'Equivalencias autorizadas',
  })
  equivalents: PublicProductSummary[];

  @Field(() => PublicCompatibility, {
    nullable: true,
    description: 'Only in vehicle searches',
  })
  compatibility: PublicCompatibility | null;
}

@ObjectType({ description: 'Empty state message (search.empty)' })
export class SearchMessage {
  @Field()
  code: string;

  @Field()
  text: string;
}

@ObjectType()
export class ProductSearchResult {
  @Field(() => Int)
  total: number;

  @Field(() => [PublicProduct])
  items: PublicProduct[];

  @Field(() => SearchMessage, {
    nullable: true,
    description: 'Presente cuando total = 0',
  })
  emptyMessage: SearchMessage | null;
}

@ObjectType()
export class VariantOption {
  @Field({
    description: 'Value to send in the field named by VariantRequired.field',
  })
  value: string;

  @Field()
  label: string;
}

@ObjectType({
  description:
    'A variant must be picked before candidates are confirmed (SE-01 AC2, RN-01)',
})
export class VariantRequired {
  @Field(() => VariantKind)
  kind: VariantKind;

  @Field({
    description: 'VehicleSearchInput field to fill: carId or determinantValue',
  })
  field: string;

  @Field({
    description:
      'Variable name: translated for engines, the category variable from the database otherwise',
  })
  variable: string;

  @Field(() => [VariantOption])
  options: VariantOption[];
}

export const VehicleSearchResult = createUnionType({
  name: 'VehicleSearchResult',
  types: () => [ProductSearchResult, VariantRequired] as const,
  resolveType: (value: { __typename?: string }) =>
    value.__typename === 'VariantRequired'
      ? VariantRequired
      : ProductSearchResult,
});

@InputType({
  description:
    'Fields are optional in the schema so the API can answer VAL-001 naming the missing field',
})
export class VehicleSearchInput {
  @Field(() => BigIntScalar, { nullable: true })
  brandId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true })
  modelId?: bigint | null;

  @Field(() => Int, { nullable: true })
  year?: number | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Engine variant, from VariantRequired.options',
  })
  carId?: bigint | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Part category (includes subcategories)',
  })
  categoryId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Determinant variable value, from VariantRequired.options',
  })
  determinantValue?: string | null;
}

@ObjectType()
export class VehicleOption {
  @Field(() => BigIntScalar)
  id: bigint;

  @Field()
  name: string;
}
