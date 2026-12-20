import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { SystemParameter } from '../graphql/generated/models.js';
import { SystemParameterService } from './system-parameters.service.js';
import { UpdateSystemParameterInput } from './system-parameters.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Business parameters (PL-17). Only the keys of the catalog exist; changes are validated and audited. */
@Resolver()
export class SystemParametersResolver {
  constructor(private readonly parameters: SystemParameterService) {}

  @Query(() => [SystemParameter], {
    description:
      'Parameters with value, type, description and last change, by key',
  })
  systemParameters(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.parameters.list(skip, take);
  }

  @Query(() => SystemParameter)
  systemParameter(@Args('key') key: string) {
    return this.parameters.find(key);
  }

  @Mutation(() => SystemParameter, {
    description:
      'Changes a value. Applies to new operations only; the reason goes to the audit log',
  })
  updateSystemParameter(
    @Args('input', { type: () => UpdateSystemParameterInput })
    input: UpdateSystemParameterInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.parameters.update(input, auditActor(user, ctx));
  }
}
