import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
} from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { ControlQueryRun } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@ObjectType({
  description:
    'Where to send the PDF: PUT the file to url with these headers before it expires, then call uploadTechnicalSource with fileKey',
})
export class TechnicalSourceUploadTicket {
  @Field(() => String, { description: 'Pass it to uploadTechnicalSource' })
  fileKey!: string;

  @Field(() => String, { description: 'Presigned storage URL' })
  url!: string;

  @Field(() => String, { description: 'Always PUT' })
  method!: string;

  @Field(() => GraphQLJSON, {
    description:
      'Headers the PUT must send as they are (Content-Type, Content-Length)',
  })
  headers!: Record<string, string>;

  @Field(() => GraphQLISODateTime)
  expiresAt!: Date;
}

@InputType()
export class UploadTechnicalSourceInput {
  @Field(() => String, {
    nullable: true,
    description:
      'fileKey from requestTechnicalSourceUpload, once the PDF is uploaded',
  })
  fileKey?: string | null;

  @Field(() => String, { nullable: true, description: 'Up to 250 characters' })
  title?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'SUPPLIER_CATALOG, OEM_MANUAL or INTERNAL_VERIFIED_CASE',
  })
  sourceType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Up to 50 characters; title and version together are unique',
  })
  version?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      'Source this one replaces: its control queries are copied, and publishing retires it',
  })
  replacesSourceId?: bigint | null;
}

@InputType()
export class TechnicalSourceFilter {
  @Field(() => Boolean, { nullable: true })
  isActive?: boolean | null;

  @Field(() => String, { nullable: true })
  sourceType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Part of the title, any case',
  })
  title?: string | null;
}

@ObjectType({
  description: 'One run of the 20 control queries of a source (RN-25)',
})
export class ControlRunResult {
  @Field(() => String)
  runBatchId!: string;

  @Field(() => String)
  embeddingModel!: string;

  @Field(() => Int)
  total!: number;

  @Field(() => Int, {
    description: 'Queries whose reference came in the first three results',
  })
  passed!: number;

  @Field(() => Boolean, { description: 'true with at least 18 of 20' })
  canPublish!: boolean;

  @Field(() => [ControlQueryRun])
  runs!: ControlQueryRun[];
}
