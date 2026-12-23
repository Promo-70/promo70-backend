import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Mutation, Resolver } from '@nestjs/graphql';
import { auditActor } from '../common/audit.js';
import { User } from '../graphql/generated/models.js';
import type { AuthUser } from './auth.repository.js';
import { StaffUsersService } from './staff-users.service.js';
import {
  CreateStaffUserInput,
  SetUserActiveInput,
  StaffUserPayload,
} from './staff-users.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Staff accounts and activation (PL-16). The generic User mutations do not exist. */
@Resolver()
export class StaffUsersResolver {
  constructor(private readonly staff: StaffUsersService) {}

  @Mutation(() => StaffUserPayload, {
    description:
      'Creates an active staff account with its roles and emails a link to choose the password. Audited',
  })
  createStaffUser(
    @Args('input', { type: () => CreateStaffUserInput }) input: CreateStaffUserInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.staff.create(input, auditActor(user, ctx));
  }

  @Mutation(() => User, {
    description:
      'Activates or deactivates a user. Deactivating needs a reason and ends every open session. Audited',
  })
  setUserActive(
    @Args('input', { type: () => SetUserActiveInput }) input: SetUserActiveInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.staff.setActive(input, auditActor(user, ctx));
  }
}
