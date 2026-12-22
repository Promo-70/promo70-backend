import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
} from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@ObjectType({
  description:
    'Where to send the CSV: PUT the file to url with these headers before it expires, then call createImportBatch with fileKey',
})
export class ImportUploadTicket {
  @Field(() => String)
  fileKey!: string;

  @Field(() => String)
  url!: string;

  @Field(() => String)
  method!: string;

  @Field(() => GraphQLJSON, {
    description: 'Headers the PUT must send as they are',
  })
  headers!: Record<string, string>;

  @Field(() => GraphQLISODateTime)
  expiresAt!: Date;
}

@InputType()
export class CreateImportBatchInput {
  @Field(() => String, {
    nullable: true,
    description:
      'PRODUCTS (CARS, COMPATIBILITIES, PARTNERS, PRICES and INITIAL_STOCK come in later phases)',
  })
  importType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'fileKey from requestImportUpload, once the CSV is uploaded',
  })
  fileKey?: string | null;
}

@InputType()
export class ImportBatchFilter {
  @Field(() => String, { nullable: true })
  importType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'VALIDATING, REJECTED, READY, APPROVED or IMPORTED',
  })
  status?: string | null;
}

@ObjectType({
  description:
    'One problem in the file: its line (the header is line 1), column and reason',
})
export class ImportRowError {
  @Field(() => Int)
  row!: number;

  @Field(() => String, {
    description: 'Column name, or file for problems with the whole file',
  })
  field!: string;

  @Field(() => String, {
    description:
      'REQUIRED, INVALID, TOO_LONG, NOT_FOUND, DUPLICATE, FORBIDDEN or CONFLICT',
  })
  reason!: string;

  @Field(() => String, { description: 'The reason in the request language' })
  message!: string;
}

@ObjectType()
export class ImportTemplateColumn {
  @Field(() => String)
  name!: string;

  @Field(() => Boolean)
  required!: boolean;

  @Field(() => String)
  description!: string;
}

@ObjectType({
  description:
    'Template of an import type: its columns and a CSV with the header and an example row',
})
export class ImportTemplate {
  @Field(() => String)
  importType!: string;

  @Field(() => [ImportTemplateColumn])
  columns!: ImportTemplateColumn[];

  @Field(() => String, {
    description: 'UTF-8, comma separated, header on the first line',
  })
  csv!: string;
}
