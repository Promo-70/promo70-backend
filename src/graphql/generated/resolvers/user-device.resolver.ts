// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { UserDeviceCreateInput, UserDeviceUpdateInput, UserDeviceWhereInput } from '../inputs.js';
import { UserDevice, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => UserDevice)
export class UserDeviceResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [UserDevice], { name: "userDevices" })
  userDevices(
    @Args('where', { type: () => UserDeviceWhereInput, nullable: true }) where?: UserDeviceWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("userDevice", { where, skip, take });
  }

  @Query(() => Int, { name: "userDevicesCount" })
  userDevicesCount(@Args('where', { type: () => UserDeviceWhereInput, nullable: true }) where?: UserDeviceWhereInput) {
    return this.crud.count("userDevice", where);
  }

  @Query(() => UserDevice, { name: "userDevice", nullable: true })
  userDevice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("userDevice", id);
  }

  @Mutation(() => UserDevice, { name: "createUserDevice" })
  createUserDevice(@Args('data', { type: () => UserDeviceCreateInput }) data: UserDeviceCreateInput) {
    return this.crud.create("userDevice", data);
  }

  @Mutation(() => UserDevice, { name: "updateUserDevice" })
  updateUserDevice(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => UserDeviceUpdateInput }) data: UserDeviceUpdateInput,
  ) {
    return this.crud.update("userDevice", id, data, false);
  }

  @Mutation(() => UserDevice, { name: "deleteUserDevice" })
  deleteUserDevice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("userDevice", id);
  }

  @ResolveField("user", () => User)
  user(@Parent() parent: UserDevice) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }
}
