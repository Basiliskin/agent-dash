// Boots the real app for e2e tests: a temporary database and repo, and the fake `claude`. Not a test suite itself.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../../app.module.js';
import { makeTestRepo } from '../../test-support/test-repo.test.js';

export interface BootedApp {
  readonly app: INestApplication;
  readonly url: string;
  readonly repo: string;
}

export async function bootApp(fakeEnv: Record<string, string> = {}): Promise<BootedApp> {
  const repo = makeTestRepo();
  Object.assign(process.env, {
    AGENT_BOARD_DATA_DIR: mkdtempSync(join(tmpdir(), 'board-e2e-')),
    AGENT_BOARD_REPO: repo,
    CLAUDE_BIN: join(import.meta.dirname, '../../test-support/fake-claude.mjs'),
    ...fakeEnv,
  });
  const app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0);
  return { app, url: (await app.getUrl()).replace('[::1]', 'localhost'), repo };
}
