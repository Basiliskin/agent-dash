import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { CONFIG } from './board.module.js';
import { LOOPBACK, type ServerConfig } from './infrastructure/config.js';
import { allowAttachmentBodies } from './interface/http/body-limit.js';
import { refuseForeignHosts } from './interface/http/host-check.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  allowAttachmentBodies(app);
  const config = app.get<ServerConfig>(CONFIG);
  // The board forwards /api here, so the browser sees one address and needs no CORS: see docs/adr/0006.
  refuseForeignHosts(app, config.remoteHost);
  // Stops running sessions on Ctrl-C, so they are resumed at the next start instead of left orphaned.
  app.enableShutdownHooks();
  // Only this machine can reach the server: it runs agents and pushes branches, and has no login.
  await app.listen(config.port, LOOPBACK);
}

void bootstrap();
