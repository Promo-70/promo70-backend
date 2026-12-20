import { Args, Int, Query, Resolver } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';
import { StockService } from './stock.service.js';
import {
  ProductSearchResult,
  VehicleOption,
  VehicleSearchInput,
  VehicleSearchResult,
} from './stock.types.js';

/** Public part search for Web (SE-01). Controlled via src/rbac/public-routes.ts. */
@Resolver()
export class StockResolver {
  constructor(private readonly search: StockService) {}

  @Query(() => ProductSearchResult, {
    description:
      'Searches by OEM or alternate code; ignores hyphens and spaces',
  })
  searchByCode(
    @Args('code', { type: () => String, nullable: true }) code?: string | null,
  ) {
    return this.search.searchByCode(code ?? '');
  }

  @Query(() => VehicleSearchResult, {
    description:
      'Searches by vehicle. Returns VariantRequired when the engine or the determinant variable is missing',
  })
  searchByVehicle(
    @Args('input', { type: () => VehicleSearchInput })
    input: VehicleSearchInput,
  ) {
    return this.search.searchByVehicle(input);
  }

  @Query(() => [VehicleOption], {
    description: 'Brands with cars in the catalog',
  })
  vehicleBrands() {
    return this.search.vehicleBrands();
  }

  @Query(() => [VehicleOption], {
    description: 'Models of the brand with cars in the catalog',
  })
  vehicleModels(
    @Args('brandId', { type: () => BigIntScalar, nullable: true })
    brandId?: bigint | null,
  ) {
    return this.search.vehicleModels(brandId);
  }

  @Query(() => [Int], {
    description: 'Available years for the model, newest first',
  })
  vehicleYears(
    @Args('modelId', { type: () => BigIntScalar, nullable: true })
    modelId?: bigint | null,
  ) {
    return this.search.vehicleYears(modelId);
  }
}
