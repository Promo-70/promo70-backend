import { Field, InputType, Int } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@InputType({
  description:
    'Shared, customer and supplier fields of a partner. Fields of a side the partner does not have are refused',
})
export class PartnerCreateInput {
  @Field(() => String, {
    nullable: true,
    description:
      'RIF or cédula: V, E, J, P or G and 5 to 10 digits. Separators are removed',
  })
  taxId?: string | null;

  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'CUSTOMER, SUPPLIER or BOTH',
  })
  partnerType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Customers only: PARTICULAR, WORKSHOP_MECHANIC or FLEET',
  })
  customerCategory?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Customers only; needs partners.credit.update',
  })
  priceListId?: bigint | null;

  @Field(() => String, { nullable: true })
  email?: string | null;

  @Field(() => String, { nullable: true })
  phone?: string | null;

  @Field(() => String, { nullable: true })
  address?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Customers only, USD with 2 decimals; needs partners.credit.update. On update a customer keeps it: change it with setCustomerCredit (VAL-001 otherwise)',
  })
  creditLimitUsd?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      'Needs partners.credit.update. On update a customer keeps it: change it with setCustomerCredit (VAL-001 otherwise)',
  })
  paymentTermId?: bigint | null;

  @Field(() => Int, { nullable: true, description: 'Suppliers only, 0 to 365' })
  supplierLeadTimeDays?: number | null;

  @Field(() => String, {
    nullable: true,
    description: 'Suppliers only, up to 2000 characters',
  })
  supplierConditions?: string | null;

  @Field(() => Boolean, { nullable: true })
  acceptsMarketingContact?: boolean | null;

  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;
}

@InputType({
  description: 'Only the fields sent change; null clears an optional field',
})
export class PartnerUpdateInput extends PartnerCreateInput {}

@InputType({
  description: 'What a user may change on their own partner record',
})
export class MyPartnerUpdateInput {
  @Field(() => String, { nullable: true })
  taxId?: string | null;

  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => String, { nullable: true })
  email?: string | null;

  @Field(() => String, { nullable: true })
  phone?: string | null;

  @Field(() => String, { nullable: true })
  address?: string | null;

  @Field(() => Boolean, { nullable: true })
  acceptsMarketingContact?: boolean | null;
}

@InputType()
export class PartnerFilter {
  @Field(() => String, {
    nullable: true,
    description:
      'CUSTOMER (customers and BOTH), SUPPLIER (suppliers and BOTH) or BOTH',
  })
  partnerType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Part of the name, tax id or email',
  })
  search?: string | null;

  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;
}
