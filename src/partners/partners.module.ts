import { Module } from '@nestjs/common';
import { PARTNERS_REPOSITORY } from './partners.repository.js';
import { PartnersResolver } from './partners.resolver.js';
import { PartnersService } from './partners.service.js';
import { PrismaPartnersRepository } from './prisma-partners.repository.js';

/** Customers and suppliers (GC-04), replacing the generic Partner CRUD. */
@Module({
  providers: [
    PartnersService,
    PartnersResolver,
    { provide: PARTNERS_REPOSITORY, useClass: PrismaPartnersRepository },
  ],
  exports: [PartnersService],
})
export class PartnersModule {}
