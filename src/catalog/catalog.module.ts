import { Module } from '@nestjs/common';
import { CatalogResolver } from './catalog.resolver.js';
import { ProductCategoryService } from './product-category.service.js';
import { ProductLinksService } from './product-links.service.js';
import { ProductService } from './product.service.js';

/** Catalog administration (categories, products, codes, equivalences, compatibilities). */
@Module({
  providers: [
    CatalogResolver,
    ProductCategoryService,
    ProductService,
    ProductLinksService,
  ],
  exports: [ProductService],
})
export class CatalogModule {}
