import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module.js';
import { PrismaReportsRepository } from './prisma-reports.repository.js';
import { REPORTS_REPOSITORY } from './reports.repository.js';
import { ReportsResolver } from './reports.resolver.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [RbacModule],
  providers: [
    ReportsService,
    ReportsResolver,
    { provide: REPORTS_REPOSITORY, useClass: PrismaReportsRepository },
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
