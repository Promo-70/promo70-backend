import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import {
  ControlQueryRun,
  TechnicalSource,
} from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { TechnicalSourceService } from './technical-source.service.js';
import {
  ControlRunResult,
  TechnicalSourceFilter,
  TechnicalSourceUploadTicket,
  UploadTechnicalSourceInput,
} from './technical-source.types.js';

const ID = { type: () => BigIntScalar };

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Technical sources the assistant cites (SE-04): upload, control queries and publication.
 * Access rules live in `src/rbac/rules.ts` (catalog.technicalSource.read|upload|publish).
 */
@Resolver(() => TechnicalSource)
export class TechnicalSourceResolver {
  constructor(private readonly sources: TechnicalSourceService) {}

  @Query(() => [TechnicalSource], { description: 'Newest first' })
  technicalSources(
    @Args('filter', { type: () => TechnicalSourceFilter, nullable: true })
    filter?: TechnicalSourceFilter,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', {
      type: () => Int,
      nullable: true,
      description: 'Maximum 500; default 50',
    })
    take?: number,
  ) {
    return this.sources.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  technicalSourcesCount(
    @Args('filter', { type: () => TechnicalSourceFilter, nullable: true })
    filter?: TechnicalSourceFilter,
  ) {
    return this.sources.count(filter ?? {});
  }

  @Query(() => TechnicalSource, { nullable: true })
  technicalSource(@Args('id', ID) id: bigint) {
    return this.sources.findById(id);
  }

  @Query(() => [ControlQueryRun], {
    description: 'Every control query run of the source, newest first',
  })
  controlQueryRuns(@Args('technicalSourceId', ID) technicalSourceId: bigint) {
    return this.sources.runs(technicalSourceId);
  }

  @Mutation(() => TechnicalSourceUploadTicket, {
    description:
      'Step 1 of the upload: a presigned PUT for one PDF of contentLength bytes (up to SOURCE_MAX_BYTES), valid 15 minutes',
  })
  requestTechnicalSourceUpload(
    @Args('contentLength', { type: () => Int, nullable: true })
    contentLength?: number | null,
  ) {
    return this.sources.requestUpload(contentLength);
  }

  @Mutation(() => TechnicalSource, {
    description:
      'Step 2 of the upload: checks the PDF and creates the source, inactive until published. Records who uploaded it. Audited',
  })
  uploadTechnicalSource(
    @Args('input', { type: () => UploadTechnicalSourceInput })
    input: UploadTechnicalSourceInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.sources.upload(input, auditActor(user, ctx));
  }

  @Mutation(() => ControlRunResult, {
    description:
      'Runs the 20 control queries of the source and stores every result (RN-25)',
  })
  runControlQueries(@Args('technicalSourceId', ID) technicalSourceId: bigint) {
    return this.sources.runControlQueries(technicalSourceId);
  }

  @Mutation(() => TechnicalSource, {
    description:
      'Needs the newest run with at least 18 of 20 hits. Retires the source it replaces and its fragments. Audited',
  })
  publishTechnicalSource(
    @Args('technicalSourceId', ID) technicalSourceId: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.sources.publish(technicalSourceId, auditActor(user, ctx));
  }
}
