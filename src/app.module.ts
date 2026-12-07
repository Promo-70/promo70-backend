import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { AuthorizationModule } from '@nestjs/authorization';
import { ConfigModule } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { I18nModule } from '@nestjs/i18n';
import { join } from 'node:path';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { formatGraphQLError } from './common/format-error.js';
import { GraphqlApiModule } from './graphql/graphql-api.module.js';
import { HealthModule } from './health/health.module.js';
import { i18nOptions } from './i18n/i18n.options.js';
import { PriceListsModule } from './price-lists/price-lists.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { StockModule } from './stock/stock.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    I18nModule.forRoot(i18nOptions()),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // schema.gql is written for development; production builds the schema in memory (read-only image).
      autoSchemaFile: process.env.NODE_ENV === 'production' ? true : join(process.cwd(), 'schema.gql'),
      sortSchema: true,
      formatError: formatGraphQLError,
      // The authentication guard reads the request from here.
      context: ({ req, res }: { req: unknown; res: unknown }) => ({ req, res }),
      // Apollo Sandbox on GET /graphql outside production (Nest's GraphiQL is turned off).
      graphiql: false,
      introspection: process.env.NODE_ENV !== 'production',
      plugins: process.env.NODE_ENV !== 'production' ? [ApolloServerPluginLandingPageLocalDefault({ embed: true })] : [],
    }),
    PrismaModule,
    AuthModule,
    AuthorizationModule.forRoot(),
    GraphqlApiModule,
    StockModule,
    CatalogModule,
    PriceListsModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
