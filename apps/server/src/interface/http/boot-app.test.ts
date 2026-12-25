// Boots the real app for e2e tests: a temporary database and repo, a copy of the agents folder, and the fake
// `claude`. Accepting a lesson writes an agent's role.md, so tests never point at the real agents. Not a test suite itself.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../../app.module.js';
import { REMOTE_LOGIN } from '../../remote-access.module.js';
import type { RemoteLogin } from '../../domain/login.js';
import { makeTestRepo } from '../../test-support/test-repo.test.js';
import { allowAttachmentBodies } from './body-limit.js';
import { refuseCrossSiteWrites } from './site-check.js';
import { refuseForeignHosts } from './host-check.js';
import { requireLogin } from './login-check.js';

export interface BootedApp {
  readonly app: INestApplication;
  readonly url: string;
  readonly repo: string;
  readonly dataDir: string;
  readonly agentsDir: string;
}

function emptyEnvFile(): string {
  const file = join(mkdtempSync(join(tmpdir(), 'board-env-')), 'env');
  writeFileSync(file, '');
  return file;
}

const REPO_AGENTS = join(import.meta.dirname, '../../../../../agents');

/**
 * Auto is on by default, and would answer a test's cards five seconds after they stop, so it is turned off unless the
 * test asks for it with `{ auto: true }`.
 */
export async function bootApp(
  fakeEnv: Record<string, string> = {},
  options: { readonly auto?: boolean; readonly now?: () => number } = {},
): Promise<BootedApp> {
  const repo = makeTestRepo();
  const agentsDir = join(mkdtempSync(join(tmpdir(), 'board-agents-')), 'agents');
  cpSync(REPO_AGENTS, agentsDir, { recursive: true });
  Object.assign(process.env, {
    AGENT_BOARD_AGENTS_DIR: agentsDir,
    AGENT_BOARD_DATA_DIR: mkdtempSync(join(tmpdir(), 'board-e2e-')),
    AGENT_BOARD_REPO: repo,
    // An empty folder, so no test picks up schedule files; a test that wants schedules passes its own.
    AGENT_BOARD_SCHEDULES_DIR: mkdtempSync(join(tmpdir(), 'board-schedules-')),
    AGENT_BOARD_WEBHOOKS_DIR: mkdtempSync(join(tmpdir(), 'board-webhooks-')),
    AGENT_BOARD_ROUTINES_DIR: mkdtempSync(join(tmpdir(), 'board-routines-')),
    // An empty env file, so no test reads the one in this machine's home folder.
    AGENT_BOARD_ENV_FILE: emptyEnvFile(),
    CLAUDE_BIN: join(import.meta.dirname, '../../test-support/fake-claude.mjs'),
    GH_BIN: join(import.meta.dirname, '../../test-support/fake-gh.mjs'),
    ...fakeEnv,
  });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false, bodyParser: false });
  allowAttachmentBodies(app);
  // Behind the host check and the login, as main.ts is.
  const remote = app.get<RemoteLogin | null>(REMOTE_LOGIN);
  refuseForeignHosts(app, remote?.remoteHost);
  refuseCrossSiteWrites(app, remote?.remoteHost);
  requireLogin(app, remote, options.now);
  // On loopback only, as main.ts listens.
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  if (options.auto !== true) {
    const off = { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"on":false}' };
    await fetch(`${url}/auto`, off);
  }
  return {
    app,
    url,
    repo: process.env['AGENT_BOARD_REPO'] ?? repo,
    dataDir: process.env['AGENT_BOARD_DATA_DIR'] ?? '',
    agentsDir,
  };
}
