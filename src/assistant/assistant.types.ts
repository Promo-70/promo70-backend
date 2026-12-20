import { Field, Float, ID, InputType, ObjectType } from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import {
  AssistantQueryStatus,
  SalesChannel,
} from '../generated/prisma/enums.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { PublicProductSummary } from '../stock/stock.types.js';

@InputType()
export class AskAssistantInput {
  @Field(() => String, {
    nullable: true,
    description: 'What the customer describes, up to 1000 characters',
  })
  text?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Vehicle chosen in the selectors',
  })
  carId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Vehicle as free text, e.g. "Corolla 2008 1.8"',
  })
  vehicleText?: string | null;

  @Field(() => SalesChannel, { nullable: true, description: 'WEB by default' })
  channel?: SalesChannel | null;
}

@ObjectType({ description: 'Authorized document a suggestion is based on' })
export class AssistantSource {
  @Field()
  title: string;

  @Field()
  version: string;

  @Field(() => Number, { nullable: true })
  page: number | null;

  @Field(() => String, { nullable: true })
  section: string | null;
}

@ObjectType({ description: 'A suggested part; not a confirmed compatibility' })
export class AssistantCandidate {
  @Field(() => PublicProductSummary)
  product: PublicProductSummary;

  @Field(() => Float, { description: '0 to 1' })
  confidence: number;

  @Field({
    description: 'Always true: show it apart from confirmed compatibilities',
  })
  suggestion: boolean;

  @Field(() => [AssistantSource])
  sources: AssistantSource[];
}

@ObjectType()
export class AssistantAnswer {
  @Field(() => ID, {
    description:
      'Public id of the stored question; pass it to confirmAssistantCandidate',
  })
  queryId: string;

  @Field(() => AssistantQueryStatus, {
    description:
      'ANSWER, CLARIFY (asks first) or ABSTAIN (not enough information)',
  })
  status: AssistantQueryStatus;

  @Field(() => GraphQLJSON, { nullable: true })
  interpretation: unknown;

  @Field(() => String, {
    nullable: true,
    description: 'The question to ask the customer when status is CLARIFY',
  })
  clarification: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Text for the customer: abstention, low confidence or fallback',
  })
  message: string | null;

  @Field({
    description: 'Best confidence between 0.50 and 0.70: show the warning',
  })
  lowConfidence: boolean;

  @Field({
    description:
      'The assistant did not answer in 10 s or is down: offer the conventional search',
  })
  fallback: boolean;

  @Field(() => [String], {
    description: 'searchByCode and searchByVehicle when fallback is true',
  })
  fallbackOperations: string[];

  @Field(() => [AssistantCandidate], {
    description: 'Up to 5, by confidence; empty unless ANSWER',
  })
  candidates: AssistantCandidate[];
}

@ObjectType()
export class AssistantConfirmation {
  @Field(() => ID)
  queryId: string;

  @Field(() => ID, { description: 'Public id of the chosen part' })
  productId: string;

  @Field()
  confirmed: boolean;
}
