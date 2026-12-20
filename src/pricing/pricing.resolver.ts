import { CurrentUser } from '@nestjs/authentication';
import { Args, Float, ID, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { PublicPrice } from '../stock/stock.types.js';
import { PricingService } from './pricing.service.js';

/** Price of a part in both currencies (GC-02). Public; with a customer's token it applies their price list. */
@Resolver()
export class PricingResolver {
  constructor(private readonly pricing: PricingService) {}

  @Query(() => PublicPrice, {
    description:
      'Price in USD and VES with the rate used. With a customer token, follows their price list and volume rules. ' +
      'Without a price: quoteRequired. Never shows cost or quantities',
  })
  productPrice(
    @Args('productId', {
      type: () => ID,
      description: 'Public id (UUID) of the part',
    })
    productId: string,
    @Args('quantity', { type: () => Float, nullable: true, defaultValue: 1 })
    quantity: number,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.pricing.quote(productId, quantity, user?.id ?? null);
  }
}
