import { Module } from '@nestjs/common';
import { CatalogPolicy } from './catalog.policy.js';
import { CatalogResolver } from './catalog.resolver.js';
import { ManufacturerBrandService } from './manufacturer-brand.service.js';
import { ProductCategoryService } from './product-category.service.js';
import { ProductLinksService } from './product-links.service.js';
import { ProductService } from './product.service.js';

/** Catalog administration (categories, manufacturer brands, products, codes, equivalences, compatibilities). */
@Module({
  providers: [
    CatalogPolicy,
    CatalogResolver,
    ManufacturerBrandService,
    ProductCategoryService,
    ProductService,
    ProductLinksService,
  ],
  exports: [ProductService],
})
export class CatalogModule {}
