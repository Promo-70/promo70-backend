import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { ClientCar, Sale, WarrantyClaim } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import type { ProfileViewer } from './customers.rules.js';
import { CustomersService } from './customers.service.js';
import {
  CustomerProfile,
  SaveMyCarInput,
  UpdateMyCarInput,
} from './customers.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

@Resolver(() => CustomerProfile)
export class CustomersResolver {
  constructor(
    private readonly service: CustomersService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => CustomerProfile, {
    description:
      'Consolidated profile of the signed-in customer: data, active vehicles, purchases, and claims (SC-04)',
  })
  async myProfile(@CurrentUser() user: AuthUser, @Context() ctx: object) {
    return this.service.myProfile(await this.viewer(user, ctx));
  }

  @Query(() => CustomerProfile, {
    description:
      'Consolidated profile of a customer by publicId (staff with customers.profile.read, or the customer themselves, SC-04)',
  })
  async customerProfile(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
  ) {
    return this.service.customerProfile(publicId, await this.viewer(user, ctx));
  }

  @ResolveField(() => [Sale], {
    description: 'Paginated purchase history of the customer (SC-04 RF-01)',
  })
  purchases(
    @Parent() profile: CustomerProfile,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.listPurchases(profile.partner.id, skip, take);
  }

  @ResolveField(() => [WarrantyClaim], {
    description: 'Paginated warranty claims of the customer (SC-04 RF-01)',
  })
  claims(
    @Parent() profile: CustomerProfile,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.listClaims(profile.partner.id, skip, take);
  }

  @Mutation(() => ClientCar, {
    description:
      'Saves a vehicle for the signed-in customer; usable as filter in searchByVehicle (SC-04 RF-02)',
  })
  async saveMyCar(
    @Args('input', { type: () => SaveMyCarInput }) input: SaveMyCarInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
  ) {
    return this.service.saveMyCar(input, await this.viewer(user, ctx));
  }

  @Mutation(() => ClientCar, {
    description: 'Updates a vehicle owned by the signed-in customer (SC-04 RF-02)',
  })
  async updateMyCar(
    @Args('publicId', { type: () => String }) publicId: string,
    @Args('input', { type: () => UpdateMyCarInput }) input: UpdateMyCarInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
  ) {
    return this.service.updateMyCar(
      publicId,
      input,
      await this.viewer(user, ctx),
    );
  }

  @Mutation(() => ClientCar, {
    description:
      'Deactivates (isActive = false) a vehicle owned by the signed-in customer without deleting it (SC-04 RF-02)',
  })
  async deactivateMyCar(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: object,
  ) {
    return this.service.deactivateMyCar(publicId, await this.viewer(user, ctx));
  }

  private async viewer(user: AuthUser, ctx: object): Promise<ProfileViewer> {
    const granted = await this.rbac.getPermissionsForContext(ctx, user);
    return {
      partnerId: user.partnerId ?? null,
      canReadAny: hasAnyPermission(granted, ['customers.profile.read']),
    };
  }
}
