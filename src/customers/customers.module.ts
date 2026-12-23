import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module.js';
import { CUSTOMERS_REPOSITORY } from './customers.repository.js';
import { CustomersResolver } from './customers.resolver.js';
import { CustomersService } from './customers.service.js';
import { PrismaCustomersRepository } from './prisma-customers.repository.js';

@Module({
  imports: [RbacModule],
  providers: [
    CustomersService,
    CustomersResolver,
    { provide: CUSTOMERS_REPOSITORY, useClass: PrismaCustomersRepository },
  ],
  exports: [CustomersService],
})
export class CustomersModule {}
