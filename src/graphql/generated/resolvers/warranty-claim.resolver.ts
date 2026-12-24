// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { WarrantyClaim, Sale, SaleLine, Partner, Product, User, StockPicking, Invoice } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => WarrantyClaim)
export class WarrantyClaimResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: WarrantyClaim) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("saleLine", () => SaleLine)
  saleLine(@Parent() parent: WarrantyClaim) {
    return parent.saleLineId == null ? null : this.crud.findById("saleLine", parent.saleLineId);
  }

  @ResolveField("customer", () => Partner)
  customer(@Parent() parent: WarrantyClaim) {
    return parent.customerId == null ? null : this.crud.findById("partner", parent.customerId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: WarrantyClaim) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("evaluatedByUser", () => User, { nullable: true })
  evaluatedByUser(@Parent() parent: WarrantyClaim) {
    return parent.evaluatedBy == null ? null : this.crud.findById("user", parent.evaluatedBy);
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: WarrantyClaim,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { warrantyClaimId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: WarrantyClaim,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { warrantyClaimId: parent.id }, skip, take });
  }
}
