import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { CONFIG } from './board.module.js';
import { REMOTE_LOGIN } from './remote-access.module.js';
import type { RemoteLogin } from './domain/login.js';
import { LOOPBACK, type ServerConfig } from './infrastructure/config.js';
import { allowAttachmentBodies } from './interface/http/body-limit.js';
import { refuseForeignHosts } from './interface/http/host-check.js';
import { refuseCrossSiteWrites } from './interface/http/site-check.js';
import { requireLogin } from './interface/http/login-check.js';

async function bootstrap(): Promise<void> {
  // No default parsers: only JSON bodies are read, so a plain HTML form on another site cannot send a card.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  allowAttachmentBodies(app);
  const config = app.get<ServerConfig>(CONFIG);
  // Read once into the config, then dropped, so no program the server starts inherits it: not an agent, an install,
  // nor a git hook a branch brings. The runner also strips it from what it passes on (withoutPasswordHash).
  delete process.env['AGENT_BOARD_PASSWORD_HASH'];
  // The board forwards /api here, so the browser sees one address and needs no CORS: see docs/adr/0006.
  refuseForeignHosts(app, config.remoteHost);
  // A browser page on another site may still send a write here: refuse it before any route.
  refuseCrossSiteWrites(app, config.remoteHost);
  // Requests for the remote host need the password; requests on this machine stay open.
  requireLogin(app, app.get<RemoteLogin | null>(REMOTE_LOGIN));
  new Logger('RemoteAccess').log(config.remoteAccessNote);
  // Stops running sessions on Ctrl-C, so they are resumed at the next start instead of left orphaned.
  app.enableShutdownHooks();
  // Only this machine can reach the server: it runs agents and pushes branches. Other devices reach it through the
  // board and a proxy such as `tailscale serve`, and only with the password.
  await app.listen(config.port, LOOPBACK);
}

void bootstrap();
