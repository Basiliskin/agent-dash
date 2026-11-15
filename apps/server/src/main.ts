import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { CONFIG } from './board.module.js';
import { LOOPBACK, type ServerConfig } from './infrastructure/config.js';
import { allowAttachmentBodies } from './interface/http/body-limit.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  allowAttachmentBodies(app);
  const config = app.get<ServerConfig>(CONFIG);
  app.enableCors({ origin: config.boardOrigin });
  // Stops running sessions on Ctrl-C, so they are resumed at the next start instead of left orphaned.
  app.enableShutdownHooks();
  // Only this machine can reach the server: it runs agents and pushes branches, and has no login.
  await app.listen(config.port, LOOPBACK);
}

void bootstrap();
