import {
  Field,
  GraphQLISODateTime,
  InputType,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { BigIntScalar } from '../graphql/scalars.js';
import { SyncOperationStatus } from '../graphql/generated/enums.js';

export enum SyncOperationType {
  RECEIPT = 'RECEIPT',
  INVENTORY_COUNT = 'INVENTORY_COUNT',
  QUICK_ORDER = 'QUICK_ORDER',
}

registerEnumType(SyncOperationType, {
  name: 'SyncOperationType',
  description: 'Supported offline operation types (PL-01)',
});

export enum SyncResolutionDecision {
  ACCEPT = 'ACCEPT',
  CORRECT = 'CORRECT',
  DISCARD = 'DISCARD',
}

registerEnumType(SyncResolutionDecision, {
  name: 'SyncResolutionDecision',
  description: 'Review decision for a sync operation in CONFLICT_DETECTED (PL-01)',
});

@InputType({ description: 'Single offline operation submitted by a mobile device (PL-01)' })
export class SyncOperationInput {
  @Field(() => String, { description: 'Client-generated UUIDv7 idempotency key' })
  publicId!: string;

  @Field(() => SyncOperationType)
  operationType!: SyncOperationType;

  @Field(() => GraphQLJSON)
  payload!: unknown;

  @Field(() => GraphQLISODateTime)
  createdOfflineAt!: Date;
}

@InputType({ description: 'Batch of offline operations from a single device (PL-01)' })
export class SyncBatchInput {
  @Field(() => String)
  deviceId!: string;

  @Field(() => [SyncOperationInput])
  operations!: SyncOperationInput[];
}

@ObjectType({ description: 'Per-operation outcome of syncOperations (PL-01)' })
export class SyncOperationResult {
  @Field(() => String)
  publicId!: string;

  @Field(() => SyncOperationStatus)
  status!: SyncOperationStatus;

  @Field(() => String, { nullable: true })
  conflictReason?: string | null;
}

@InputType({ description: 'Filters for listing sync queue operations (PL-01)' })
export class SyncOperationsFilterInput {
  @Field(() => SyncOperationStatus, { nullable: true })
  status?: SyncOperationStatus | null;

  @Field(() => BigIntScalar, { nullable: true })
  userId?: bigint | null;

  @Field(() => String, { nullable: true })
  deviceId?: string | null;
}

@InputType({ description: 'Manual review decision for a conflicted sync operation (PL-01)' })
export class ResolveSyncOperationInput {
  @Field(() => String)
  publicId!: string;

  @Field(() => SyncResolutionDecision)
  decision!: SyncResolutionDecision;

  @Field(() => GraphQLJSON, { nullable: true })
  correctedPayload?: unknown;

  @Field(() => String, { description: 'Mandatory audit reason (RN-18)' })
  reason!: string;
}
