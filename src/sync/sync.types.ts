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
  description:
    'Offline operation types (PL-01). RECEIPT is applied; INVENTORY_COUNT and QUICK_ORDER are validated and checked for conflicts but stay PENDING until their domain services exist',
});

/** Status of one operation in the syncOperations answer: the stored status, or REJECTED when nothing was stored. */
export enum SyncOperationResultStatus {
  PENDING = 'PENDING',
  APPLIED = 'APPLIED',
  CONFLICT_DETECTED = 'CONFLICT_DETECTED',
  RESOLVED_MANUALLY = 'RESOLVED_MANUALLY',
  DISCARDED = 'DISCARDED',
  REJECTED = 'REJECTED',
}

registerEnumType(SyncOperationResultStatus, {
  name: 'SyncOperationResultStatus',
  description:
    'Outcome of one offline operation (PL-01): the queue status, or REJECTED when the operation was refused and not stored (see error)',
});

export enum SyncResolutionDecision {
  ACCEPT = 'ACCEPT',
  CORRECT = 'CORRECT',
  DISCARD = 'DISCARD',
}

registerEnumType(SyncResolutionDecision, {
  name: 'SyncResolutionDecision',
  description:
    'Review decision for a sync operation in CONFLICT_DETECTED (PL-01)',
});

@InputType({
  description: 'Single offline operation submitted by a mobile device (PL-01)',
})
export class SyncOperationInput {
  @Field(() => String, {
    description: 'Client-generated UUIDv7 idempotency key',
  })
  publicId!: string;

  @Field(() => SyncOperationType)
  operationType!: SyncOperationType;

  @Field(() => GraphQLJSON)
  payload!: unknown;

  @Field(() => GraphQLISODateTime)
  createdOfflineAt!: Date;
}

@InputType({
  description: 'Batch of offline operations from a single device (PL-01)',
})
export class SyncBatchInput {
  @Field(() => String)
  deviceId!: string;

  @Field(() => [SyncOperationInput])
  operations!: SyncOperationInput[];
}

@ObjectType({
  description:
    'Why an offline operation was rejected: the same code and details the online mutation would return (PL-01)',
})
export class SyncOperationError {
  @Field(() => String, {
    description: 'VAL-001, CONFLICT, NOT_FOUND or FORBIDDEN',
  })
  code!: string;

  @Field(() => String)
  message!: string;

  @Field(() => String, { nullable: true })
  field?: string | null;

  @Field(() => String, { nullable: true })
  reason?: string | null;
}

@ObjectType({ description: 'Per-operation outcome of syncOperations (PL-01)' })
export class SyncOperationResult {
  @Field(() => String)
  publicId!: string;

  @Field(() => SyncOperationResultStatus)
  status!: SyncOperationResultStatus;

  @Field(() => String, { nullable: true })
  conflictReason?: string | null;

  @Field(() => SyncOperationError, {
    nullable: true,
    description: 'Set only when status is REJECTED',
  })
  error?: SyncOperationError | null;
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

@InputType({
  description: 'Manual review decision for a conflicted sync operation (PL-01)',
})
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
