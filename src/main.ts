import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import { configureCors } from './common/cors.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // CORS_ORIGINS lists the allowed front-end origins; unset allows every origin.
  configureCors(app, app.get(ConfigService).get<string>('CORS_ORIGINS'));
  // SIGTERM runs shutdown hooks: /ready answers 503 while traffic drains, then connections close.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
