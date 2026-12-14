import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import type { BackupFile, RestorePreviewView, RestoreResultView } from '@agent-board/events';
import { rawRequest } from '../../test-support/http-client.test.js';
import { BackupController, REMOTE_HOST, SECRETS_HERE_ONLY } from './backup.controller.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

const ALL = { settings: true, projects: true, schedules: true, webhooks: true, secrets: false };
const PASS = 'correct horse battery';

/** What each endpoint answers. */
interface Answers {
  '/backup': BackupFile;
  '/restore/preview': RestorePreviewView;
  '/restore': RestoreResultView;
}

async function post<P extends keyof Answers>(
  url: string,
  path: P,
  body: unknown,
): Promise<{ status: number; body: Answers[P] }> {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Answers[P] };
}

describe(BackupController.name, () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp();
  });

  afterAll(async () => {
    await booted.app.close();
  });

  it('downloads a backup of the parts picked, and finds nothing to restore on the same board', async () => {
    expect(booted.app.get(REMOTE_HOST)).toBeNull();
    const made = await post(booted.url, '/backup', { picks: ALL });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ format: 'agent-board-backup', version: 1, settings: { auto: false } });
    expect(made.body.projects?.map((p) => p.folder)).toEqual([booted.repo]);
    const preview = await post(booted.url, '/restore/preview', { file: made.body });
    expect(preview.body.secrets).toBe('none');
    expect(preview.body.items.every((item) => item.kind === 'same')).toBe(true);
  });

  it('restores what was taken through the board’s own commands', async () => {
    const made = await post(booted.url, '/backup', { picks: ALL });
    await fetch(`${booted.url}/auto`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"on":true}',
    });
    const restored = await post(booted.url, '/restore', {
      file: made.body,
      take: [{ key: 'auto' }, { key: 'project:nope', folder: '/x' }],
    });
    expect(restored.status).toBe(200);
    expect(restored.body.restored).toEqual(['Auto']);
    expect(restored.body.failed).toEqual([{ name: 'project:nope', reason: 'the backup holds no such thing' }]);
    expect(((await (await fetch(`${booted.url}/auto`)).json()) as { on: boolean }).on).toBe(false);
  });

  it('locks the env file into the backup with a passphrase, and writes it back on restore', async () => {
    const envFile = process.env['AGENT_BOARD_ENV_FILE'] ?? '';
    writeFileSync(envFile, 'ATLASSIAN_TOKEN=tok-1\n');
    const made = await post(booted.url, '/backup', { picks: { ...ALL, secrets: true }, passphrase: PASS });
    expect(JSON.stringify(made.body)).not.toContain('tok-1');
    writeFileSync(envFile, '# mine\n');
    const locked = await post(booted.url, '/restore/preview', { file: made.body });
    expect(locked.body.secrets).toBe('locked');
    const wrong = await post(booted.url, '/restore/preview', {
      file: made.body,
      passphrase: 'not it at all',
    });
    expect(wrong).toEqual({
      status: 409,
      body: expect.objectContaining({ message: 'That passphrase does not open this backup’s secrets' }) as unknown,
    });
    const restored = await post(booted.url, '/restore', {
      file: made.body,
      passphrase: PASS,
      take: [{ key: 'env:ATLASSIAN_TOKEN' }],
    });
    expect(restored.body.restored).toEqual(['the env file (ATLASSIAN_TOKEN)']);
    expect(readFileSync(envFile, 'utf8')).toBe("# mine\nATLASSIAN_TOKEN='tok-1'\n");
  });

  it('refuses with a reason a backup whose secrets ask for a cost scrypt cannot take', async () => {
    const secrets = { kdf: 'scrypt', n: 3, r: 1, p: 1, salt: 'AAAA', iv: 'AAAA', tag: 'AAAA', data: 'AAAA' };
    const file = { format: 'agent-board-backup', version: 1, madeAt: 'x', secrets };
    const answer = await fetch(`${booted.url}/restore/preview`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file, passphrase: 'whatever123' }),
    });
    expect(answer.status).toBe(409);
    expect(((await answer.json()) as { message: string }).message).toBe(
      'secrets.n must be a power of two, as scrypt needs',
    );
  });

  it('refuses a body that is not shaped as the page sends it', async () => {
    expect((await post(booted.url, '/backup', [])).status).toBe(400);
    expect((await post(booted.url, '/backup', { picks: 'all' })).status).toBe(400);
    expect((await post(booted.url, '/backup', { picks: {} })).status).toBe(409);
    expect((await post(booted.url, '/backup', { picks: ALL, passphrase: 7 })).status).toBe(400);
    expect((await post(booted.url, '/restore', { file: {}, take: 'all' })).status).toBe(400);
    expect((await post(booted.url, '/restore', { file: {}, take: [{}] })).status).toBe(400);
    expect((await post(booted.url, '/restore', { file: {}, take: [{ key: 'auto', folder: 1 }] })).status).toBe(400);
    expect((await post(booted.url, '/restore/preview', { file: { format: 'x' } })).status).toBe(409);
  });
});

describe('backups from another device', () => {
  const REMOTE = 'mac.tail.ts.net';
  /** The hash of `right one`, made by `npm run board:password`. */
  const HASH = 'scrypt:32768:8:1:nYFu0BjCRlIL9aZtPMMCzw:HxwSQ9T-TvdnLyhZjfM765fkW1dZol6Yd8sWsKlgejw';
  const PHONE = { host: '127.0.0.1', 'x-forwarded-host': REMOTE, 'x-forwarded-for': '100.64.0.2' };
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp({ AGENT_BOARD_REMOTE_HOST: REMOTE, AGENT_BOARD_PASSWORD_HASH: HASH });
  });

  afterAll(async () => {
    await booted.app.close();
    delete process.env['AGENT_BOARD_REMOTE_HOST'];
    delete process.env['AGENT_BOARD_PASSWORD_HASH'];
  });

  it('know the remote host, and take a backup without secrets, never one with them', async () => {
    expect(booted.app.get(REMOTE_HOST)).toBe(REMOTE);
    const login = await rawRequest(`${booted.url}/login`, {
      method: 'POST',
      headers: PHONE,
      json: { password: 'right one' },
    });
    const cookie = (login.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
    const send = (path: string, json: unknown) =>
      rawRequest(`${booted.url}${path}`, { method: 'POST', headers: { ...PHONE, cookie }, json });
    expect((await send('/backup', { picks: ALL })).status).toBe(200);
    const refused = await send('/backup', { picks: { ...ALL, secrets: true }, passphrase: PASS });
    expect(refused.status).toBe(403);
    expect(JSON.parse(refused.body)).toMatchObject({ message: SECRETS_HERE_ONLY });
    expect((await send('/restore/preview', { file: {}, passphrase: PASS })).status).toBe(403);
    expect((await send('/restore', { file: {}, passphrase: PASS, take: [] })).status).toBe(403);
    const here = await post(booted.url, '/backup', { picks: { ...ALL, secrets: true }, passphrase: PASS });
    expect(here.status).toBe(200);
  });
});
