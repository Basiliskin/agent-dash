import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { CONFIG } from './board.module.js';
import type { ServerConfig } from './infrastructure/config.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get<ServerConfig>(CONFIG);
  app.enableCors({ origin: config.boardOrigin });
  await app.listen(config.port);
}

void bootstrap();
