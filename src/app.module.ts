import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ScheduleModule } from '@nestjs/schedule';
import { I18nModule } from '@nestjs/i18n';
import { StorageModule } from '@nestjs/storage';
import { join } from 'node:path';
import { AfterSalesModule } from './after-sales/after-sales.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CashClosingModule } from './cash-closing/cash-closing.module.js';
import { CreditModule } from './credit/credit.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { formatGraphQLError } from './common/format-error.js';
import { RequestContextMiddleware } from './common/request-context.js';
import { validateEnv } from './config/env.validation.js';
import { GraphqlApiModule } from './graphql/graphql-api.module.js';
import { HealthModule } from './health/health.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { PartnersModule } from './partners/partners.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { SalesModule } from './sales/sales.module.js';
import { i18nOptions } from './i18n/i18n.options.js';
import { PriceListsModule } from './price-lists/price-lists.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { ProceduresModule } from './procedures/procedures.module.js';
import { PromotionsModule } from './promotions/promotions.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PurchasingModule } from './purchasing/purchasing.module.js';
import { SystemParametersModule } from './system-parameters/system-parameters.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AppMailModule } from './mail/mail.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { RbacEngine } from './rbac/rbac.engine.js';
import { RbacModule } from './rbac/rbac.module.js';
import { RedisModule } from './redis/redis.module.js';
import { SecurityModule } from './security/security.module.js';
import { graphqlLimitsRule } from './security/graphql-limits.js';
import { graphqlLimitSettings, observeSettings } from './security/security.config.js';
import { ObserveModule } from './observe.js';
import { StockModule } from './stock/stock.module.js';
import { SyncModule } from './sync/sync.module.js';
import { storageOptions } from './storage/storage.options.js';
import { TechnicalSourcesModule } from './technical-sources/technical-sources.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // First of the global modules: they close in reverse order, so telemetry is sent last.
    ObserveModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const observe = observeSettings({
          NODE_ENV: config.get('NODE_ENV'),
          OBSERVE_APP_KEY: config.get('OBSERVE_APP_KEY'),
          OBSERVE_APP_SECRET: config.get('OBSERVE_APP_SECRET'),
          OBSERVE_SERVICE_ID: config.get('OBSERVE_SERVICE_ID'),
        });
        return {
          // Reports only in production once linked; otherwise records and sends nothing.
          enabled: observe.enabled,
          appKey: observe.appKey,
          appSecret: observe.appSecret,
          serviceId: observe.serviceId,
          http: {
            ignore: ['/health', '/ready'],
            getUserId: (req: { user?: { publicId?: string } | null }) => req.user?.publicId ?? '',
          },
        };
      },
    }),
    I18nModule.forRoot(i18nOptions()),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditModule,
    StorageModule.forRootAsync({ inject: [ConfigService], useFactory: storageOptions }),
    RedisModule,
    AppMailModule,
    AuthModule,
    RbacModule,
    SecurityModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [RbacEngine, ConfigService],
      useFactory: (rbac: RbacEngine, config: ConfigService) => ({
        // schema.gql is written for development; production builds the schema in memory (read-only image).
        autoSchemaFile: process.env.NODE_ENV === 'production' ? true : join(process.cwd(), 'schema.gql'),
        sortSchema: true,
        formatError: formatGraphQLError,
        // Depth, field and alias limits, checked before the operation runs.
        validationRules: [
          graphqlLimitsRule(
            graphqlLimitSettings({
              GRAPHQL_MAX_DEPTH: config.get('GRAPHQL_MAX_DEPTH'),
              GRAPHQL_MAX_FIELDS: config.get('GRAPHQL_MAX_FIELDS'),
              GRAPHQL_MAX_ALIASES: config.get('GRAPHQL_MAX_ALIASES'),
            }),
          ),
        ],
        // The authentication guard reads the request from here.
        context: ({ req, res }: { req: unknown; res: unknown }) => ({ req, res }),
        buildSchemaOptions: {
          fieldMiddleware: [rbac.middleware()],
        },
        // Apollo Sandbox on GET /graphql outside production (Nest's GraphiQL is turned off).
        graphiql: false,
        introspection: process.env.NODE_ENV !== 'production',
        plugins: process.env.NODE_ENV !== 'production' ? [ApolloServerPluginLandingPageLocalDefault({ embed: true })] : [],
      }),
    }),
    GraphqlApiModule,
    StockModule,
    CatalogModule,
    PriceListsModule,
    PricingModule,
    SystemParametersModule,
    PurchasingModule,
    InventoryModule,
    AssistantModule,
    TechnicalSourcesModule,
    ImportsModule,
    PartnersModule,
    SalesModule,
    CreditModule,
    PaymentsModule,
    CashClosingModule,
    ReportsModule,
    OrdersModule,
    SyncModule,
    ProceduresModule,
    PromotionsModule,
    AfterSalesModule,
    CustomersModule,
    NotificationsModule,
    HealthModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
