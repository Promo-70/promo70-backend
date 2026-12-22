import { Field, GraphQLISODateTime, InputType, Int, ObjectType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

@InputType({ description: 'Filters for authorized internal procedure and case documents (TH-01)' })
export class ProcedureDocumentFilter {
  @Field(() => String, {
    nullable: true,
    description: 'OPERATIONAL_PROCEDURE, TECHNICAL_CASE, or TRAINING_MATERIAL',
  })
  docType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Case-insensitive text search across title and Markdown content',
  })
  search?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Filter by document code (case-insensitive substring match)',
  })
  code?: string | null;
}

@ObjectType({ description: 'Authorized procedure or case document summary with provenance (TH-01)' })
export class ProcedureDocumentSummary {
  @Field(() => BigIntScalar)
  id!: bigint;

  @Field(() => String)
  publicId!: string;

  @Field(() => String)
  code!: string;

  @Field(() => String)
  title!: string;

  @Field(() => String)
  docType!: string;

  @Field(() => String)
  version!: string;

  @Field(() => String, { description: 'Full name of the author who published this version' })
  publishedByName!: string;

  @Field(() => GraphQLISODateTime)
  publishedAt!: Date;
}

@ObjectType({ description: 'Authorized procedure or case document with full Markdown content (TH-01)' })
export class ProcedureDocumentDetail extends ProcedureDocumentSummary {
  @Field(() => String)
  contentMarkdown!: string;
}

@ObjectType({ description: 'Cited internal document chunk backing an assistant response (TH-01)' })
export class ProcedureCitation {
  @Field(() => BigIntScalar)
  documentId!: bigint;

  @Field(() => String)
  documentPublicId!: string;

  @Field(() => String)
  code!: string;

  @Field(() => String)
  title!: string;

  @Field(() => String)
  version!: string;

  @Field(() => String, { nullable: true })
  section?: string | null;

  @Field(() => Int, { nullable: true })
  page?: number | null;

  @Field(() => String)
  knowledgeChunkPublicId!: string;
}

@ObjectType({ description: 'Response from the internal procedure assistant scoped to user role access (TH-01)' })
export class ProcedureAssistantAnswer {
  @Field(() => String, { description: 'Public id of the persisted AssistantQuery record' })
  queryPublicId!: string;

  @Field(() => String, { description: 'ANSWER, ABSTAIN, or FALLBACK' })
  status!: string;

  @Field(() => String, { nullable: true })
  answer?: string | null;

  @Field(() => String, { nullable: true })
  message?: string | null;

  @Field(() => [ProcedureCitation])
  citations!: ProcedureCitation[];
}
