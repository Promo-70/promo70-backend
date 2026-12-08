import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { corsOptions } from './common/cors.options.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors(corsOptions());
  // SIGTERM runs shutdown hooks: /ready answers 503 while traffic drains, then connections close.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
