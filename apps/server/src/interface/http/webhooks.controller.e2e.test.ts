// A local program calls a webhook with its secret: the card goes straight to Ready and runs, a second call while it is
// open is skipped, and wrong secrets, unknown names and calls from other machines are refused.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, WebhookView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { SECRET_HEADER, WebhooksController } from './webhooks.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'webhooks-'));
  const card = { title: 'Build failed', goal: 'Find why', agent: 'builder', work: 'general' };
  writeFileSync(join(dir, 'build-failed.json'), JSON.stringify({ ...card, secretEnv: 'E2E_BUILD_HOOK_SECRET' }));
  writeFileSync(join(dir, 'unset.json'), JSON.stringify({ ...card, secretEnv: 'E2E_UNSET_SECRET' }));
  booted = await bootApp({
    AGENT_BOARD_WEBHOOKS_DIR: dir,
    E2E_BUILD_HOOK_SECRET: 's3cret',
    FAKE_CLAUDE_REPORT: '# Why',
  });
});

afterAll(async () => {
  await booted.app.close();
});

function call(name: string, secret: string | undefined, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}/webhooks/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret === undefined ? {} : { [SECRET_HEADER]: secret }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function get<T>(path: string): Promise<T> {
  return (await (await fetch(`${booted.url}${path}`)).json()) as T;
}

describe(WebhooksController.name, () => {
  it('is served only on this machine’s loopback address', () => {
    expect(new URL(booted.url).hostname).toBe('127.0.0.1');
  });

  it('makes the card in Ready with the caller’s text, runs it, and skips a call while it is open', async () => {
    const made = await call('build-failed', 's3cret', { text: 'tsc: 3 errors' });
    expect(made.status).toBe(202);
    const { outcome, cardId } = (await made.json()) as { outcome: string; cardId: string };
    expect(outcome).toBe('made');

    const skipped = (await (await call('build-failed', 's3cret')).json()) as { outcome: string; cardId: string };
    expect(skipped).toEqual({ outcome: 'skipped', cardId });

    const card = await get<CardDetailView>(`/cards/${cardId}`);
    expect(card).toMatchObject({ webhook: 'build-failed', goal: 'Find why\n\nThe caller sent:\n\ntsc: 3 errors' });
    const trace = await get<{ text: string }[]>(`/cards/${cardId}/trace`);
    expect(trace.map((e) => e.text).slice(0, 2)).toEqual([
      'Created by webhook build-failed with builder',
      'Moved to Ready',
    ]);
    expect(trace.map((e) => e.text)).toContainEqual(expect.stringMatching(/^Skipped a call to webhook build-failed/));

    const list = await get<WebhookView[]>('/webhooks');
    expect(list.map((w) => [w.name, w.cards[0]?.cardId ?? w.problem])).toEqual([
      ['build-failed', cardId],
      ['unset', "webhooks/unset.json: its secret E2E_UNSET_SECRET is not set in the server's environment"],
    ]);
    expect(JSON.stringify(list)).not.toContain('s3cret');
  });

  it('refuses a wrong or missing secret, an unknown webhook, a broken one and text that is not text', async () => {
    expect((await call('build-failed', 'guess')).status).toBe(401);
    expect((await call('build-failed', undefined)).status).toBe(401);
    expect((await call('nope', 's3cret')).status).toBe(404);
    expect((await call('unset', 'anything')).status).toBe(422);
    expect((await call('build-failed', 's3cret', { text: 3 })).status).toBe(400);
  });

  it('refuses a call that does not come from this machine', async () => {
    const controller = booted.app.get(WebhooksController);
    await expect(
      controller.call('build-failed', 's3cret', {}, { socket: { remoteAddress: '192.168.1.20' } }),
    ).rejects.toThrow('only from this machine');
  });
});
