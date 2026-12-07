import { Field, InputType, Int } from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { ProductFitmentType } from '../graphql/generated/enums.js';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the services, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@InputType()
export class ProductCategoryCreateInput {
  @Field(() => BigIntScalar, { nullable: true, description: 'Parent category; empty for a root (system) category' })
  parentId?: bigint | null;

  @Field(() => String, { nullable: true, description: 'Up to 150 characters, unique among its sibling categories' })
  name?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'URL path, e.g. motor/filtros/filtro-de-aceite. Omitted: built from the parent slug and the name',
  })
  slug?: string | null;

  @Field(() => Int, { nullable: true, description: 'Menu order; default 0' })
  sortOrder?: number | null;

  @Field(() => Int, { nullable: true, description: 'Warranty days (RN-11); default 30' })
  warrantyCoverageDays?: number | null;

  @Field(() => String, { nullable: true, description: 'Technical variable required in ambiguous searches (RN-01)' })
  determinantVariableName?: string | null;

  @Field(() => Boolean, { nullable: true, description: 'Default true' })
  isActive?: boolean | null;
}

@InputType({ description: 'Only the fields sent change; null clears an optional field' })
export class ProductCategoryUpdateInput extends ProductCategoryCreateInput {}

@InputType()
export class ProductCategoryFilter {
  @Field(() => BigIntScalar, { nullable: true, description: 'Children of this category' })
  parentId?: bigint | null;

  @Field(() => Boolean, { nullable: true, description: 'Only root categories' })
  rootsOnly?: boolean | null;

  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;

  @Field(() => String, { nullable: true, description: 'Part of the name or the slug, any case' })
  search?: string | null;
}

@InputType()
export class ManufacturerBrandCreateInput {
  @Field(() => String, { nullable: true, description: 'Part maker name, up to 100 characters, unique' })
  name?: string | null;

  @Field(() => Boolean, { nullable: true, description: 'Default true' })
  isActive?: boolean | null;
}

@InputType({ description: 'Only the fields sent change' })
export class ManufacturerBrandUpdateInput extends ManufacturerBrandCreateInput {}

@InputType()
export class ManufacturerBrandFilter {
  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;

  @Field(() => String, { nullable: true, description: 'Part of the name, any case' })
  search?: string | null;
}

@InputType()
export class ProductCreateInput {
  @Field(() => BigIntScalar, { nullable: true })
  categoryId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true })
  unitMeasureId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true })
  taxId?: bigint | null;

  @Field(() => String, { nullable: true, description: 'Original OEM code (RF-01.1). Stored uppercased' })
  oemCode?: string | null;

  @Field(() => String, { nullable: true, description: 'Internal code or barcode, unique. Stored uppercased' })
  internalSku?: string | null;

  @Field(() => String, { nullable: true, description: 'Up to 250 characters' })
  name?: string | null;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Manufacturer brand id (e.g. Denso, Gabriel, Moog)' })
  manufacturerBrandId?: bigint | null;

  @Field(() => ProductFitmentType, { nullable: true, description: 'Default SPECIFIC' })
  fitmentType?: ProductFitmentType | null;

  @Field(() => GraphQLJSON, { nullable: true, description: 'Key-value technical attributes (a JSON object)' })
  technicalSpecs?: unknown;

  @Field(() => DecimalScalar, { nullable: true, description: 'List price in USD, 2 decimals, not negative' })
  priceUsd?: string | null;

  @Field(() => DecimalScalar, { nullable: true, description: 'Cost in USD, 2 decimals, not negative. Default 0' })
  costUsd?: string | null;

  @Field(() => Boolean, { nullable: true, description: 'Default true' })
  isActive?: boolean | null;
}

@InputType({
  description: 'Only the fields sent change; null clears an optional field. Stock quantities are not editable here (StockQuant is the source)',
})
export class ProductUpdateInput extends ProductCreateInput {}

@InputType()
export class ProductFilter {
  @Field(() => BigIntScalar, { nullable: true, description: 'Products of this category (not of its subcategories)' })
  categoryId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Products of this manufacturer brand' })
  manufacturerBrandId?: bigint | null;

  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;

  @Field(() => ProductFitmentType, { nullable: true })
  fitmentType?: ProductFitmentType | null;

  @Field(() => String, { nullable: true, description: 'Part of the name, OEM code, internal SKU or brand, any case' })
  search?: string | null;
}

@InputType()
export class ProductAlternateCodeCreateInput {
  @Field(() => BigIntScalar, { nullable: true })
  productId?: bigint | null;

  @Field(() => String, { nullable: true, description: 'Stored uppercased; must differ from the product OEM code' })
  alternateCode?: string | null;

  @Field(() => String, { nullable: true, description: 'Brand that uses this code, e.g. Bosch' })
  brandReference?: string | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Active technical source (RN-02)' })
  technicalSourceId?: bigint | null;
}

@InputType()
export class ProductAlternateCodeUpdateInput {
  @Field(() => String, { nullable: true })
  alternateCode?: string | null;

  @Field(() => String, { nullable: true })
  brandReference?: string | null;

  @Field(() => BigIntScalar, { nullable: true })
  technicalSourceId?: bigint | null;
}

@InputType()
export class ProductEquivalenceCreateInput {
  @Field(() => BigIntScalar, { nullable: true })
  productId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Must be another product' })
  equivalentProductId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Active technical source (RN-02)' })
  technicalSourceId?: bigint | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;

  @Field(() => Boolean, { nullable: true, description: 'Default true: the equivalence works both ways' })
  isBidirectional?: boolean | null;
}

@InputType()
export class ProductEquivalenceUpdateInput {
  @Field(() => BigIntScalar, { nullable: true })
  technicalSourceId?: bigint | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;

  @Field(() => Boolean, { nullable: true })
  isBidirectional?: boolean | null;
}

@InputType({ description: 'Exactly one of carId or engineId' })
export class ProductCompatibilityCreateInput {
  @Field(() => BigIntScalar, { nullable: true, description: 'A SPECIFIC product' })
  productId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Fits this vehicle' })
  carId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Fits every vehicle with this engine' })
  engineId?: bigint | null;

  @Field(() => BigIntScalar, { nullable: true, description: 'Active technical source (RN-02)' })
  technicalSourceId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Value of the category determinant variable. Required when the category defines one, empty otherwise',
  })
  determinantVariableValue?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}

@InputType({ description: 'To change the product or the vehicle, delete the compatibility and create another' })
export class ProductCompatibilityUpdateInput {
  @Field(() => BigIntScalar, { nullable: true })
  technicalSourceId?: bigint | null;

  @Field(() => String, { nullable: true })
  determinantVariableValue?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}
