import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '20' });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const shot = { number: 1, name: 'shot.png', mediaType: 'image/png', data: PNG.toString('base64') };
const log = {
  number: 2,
  name: 'server log.txt',
  mediaType: 'text/plain',
  data: Buffer.from('boom').toString('base64'),
};

function recordClaudeArgs(): () => string[] {
  const record = join(mkdtempSync(join(tmpdir(), 'claude-rec-')), 'record.json');
  vi.stubEnv('FAKE_CLAUDE_RECORD', record);
  return () => (JSON.parse(readFileSync(record, 'utf8')) as { args: string[] }).args;
}

const flagValue = (args: string[], flag: string): string => String(args[args.indexOf(flag) + 1]);

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function getCard(id: string): Promise<CardDetailView> {
  return (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
}

async function waitForReview(id: string, sessions = 1): Promise<CardDetailView> {
  for (let i = 0; i < 200; i += 1) {
    const card = await getCard(id);
    const results = card.sessionLines.filter((l) => l.kind === 'result').length;
    if (card.column === 'needs_review' && results >= sessions) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached review`);
}

async function cardWithFiles(): Promise<CardSummaryView> {
  const goal = 'The button in [image 1] is off; the log is [file 2]';
  const response = await send('POST', '/cards', { title: 'Fix button', goal, attachments: [shot, log] });
  expect(response.status).toBe(201);
  return (await response.json()) as CardSummaryView;
}

describe('attachments', () => {
  it('keeps a new card’s files, and serves a picture to show and any other file to download', async () => {
    const card = await cardWithFiles();
    expect((await getCard(card.id)).attachments).toEqual([
      { number: 1, name: 'shot.png', mediaType: 'image/png', size: PNG.length },
      { number: 2, name: 'server log.txt', mediaType: 'text/plain', size: 4 },
    ]);

    const picture = await fetch(`${booted.url}/cards/${card.id}/attachments/1`);
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toBe('image/png');
    expect(picture.headers.get('content-disposition')).toBe("inline; filename*=UTF-8''shot.png");
    expect(picture.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await picture.arrayBuffer())).toEqual(PNG);

    const file = await fetch(`${booted.url}/cards/${card.id}/attachments/2`);
    expect(file.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''server%20log.txt");
    expect(await file.text()).toBe('boom');

    expect((await fetch(`${booted.url}/cards/${card.id}/attachments/3`)).status).toBe(404);
    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    expect(trace[0]?.attachments).toHaveLength(2);
  });

  it('tells every task where the goal’s files are, and lets its sandbox read them', async () => {
    const lastArgs = recordClaudeArgs();
    const card = await cardWithFiles();
    await send('POST', `/cards/${card.id}/ready`);
    await waitForReview(card.id);
    const folder = join(booted.dataDir, 'attachments', card.id);
    expect(flagValue(lastArgs(), '-p')).toContain(`[image 1] shot.png: ${folder}/1-shot.png`);
    const settings = JSON.parse(readFileSync(flagValue(lastArgs(), '--settings'), 'utf8')) as {
      sandbox: { filesystem: { allowRead: string[] } };
    };
    expect(settings.sandbox.filesystem.allowRead).toContain(folder);
  });

  it('gives a send-back’s files to the task it returns to, numbered after the goal’s', async () => {
    const lastArgs = recordClaudeArgs();
    const card = await cardWithFiles();
    await send('POST', `/cards/${card.id}/ready`);
    await waitForReview(card.id);
    const again = { ...shot, number: 3, name: 'still.png' };
    const repeated = await send('POST', `/cards/${card.id}/reject`, { comment: 'Same', attachments: [shot] });
    expect(repeated.status).toBe(409);
    const response = await send('POST', `/cards/${card.id}/reject`, { comment: 'See [image 3]', attachments: [again] });
    expect(response.status).toBe(200);
    await waitForReview(card.id, 2);
    expect(flagValue(lastArgs(), '-p')).toContain('[image 3] still.png:');
    expect((await getCard(card.id)).attachments[2]).toMatchObject({ number: 3, taskId: expect.any(String) as string });
  });

  it('adds an edit’s files to the goal, numbered after the card’s, for every task to read', async () => {
    const lastArgs = recordClaudeArgs();
    const card = await cardWithFiles();
    const added = { ...shot, number: 3, name: 'more.png' };
    const goal = 'The button in [image 1] is off; the log is [file 2]; also [image 3]';
    const response = await send('PUT', `/cards/${card.id}`, { title: 'Fix button', goal, attachments: [added] });
    expect(response.status).toBe(200);
    expect((await getCard(card.id)).attachments[2]).toEqual({
      number: 3,
      name: 'more.png',
      mediaType: 'image/png',
      size: PNG.length,
    });
    await send('POST', `/cards/${card.id}/ready`);
    await waitForReview(card.id);
    expect(flagValue(lastArgs(), '-p')).toContain('[image 3] more.png:');
  });

  it('refuses a body whose files cannot be read, or one over the limits, and makes no card', async () => {
    const before = ((await (await fetch(`${booted.url}/cards`)).json()) as unknown[]).length;
    const card = { title: 'T', goal: 'G' };
    expect((await send('POST', '/cards', { ...card, attachments: 'shot.png' })).status).toBe(400);
    expect((await send('POST', '/cards', { ...card, attachments: [{ number: 1, name: 'a' }] })).status).toBe(400);
    expect((await send('POST', '/cards', { ...card, attachments: [{ name: 'a', data: '' }] })).status).toBe(400);
    const big = { ...log, number: 1, data: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') };
    const over = await send('POST', '/cards', { ...card, attachments: [big] });
    expect(over.status).toBe(409);
    expect(((await over.json()) as { message: string }).message).toBe('server log.txt is over 10 MB');
    const untyped = { number: 1, name: 'notes', mediaType: '', data: '' };
    const made = (await (await send('POST', '/cards', { ...card, attachments: [untyped] })).json()) as CardSummaryView;
    expect((await getCard(made.id)).attachments[0]?.mediaType).toBe('application/octet-stream');
    expect(((await (await fetch(`${booted.url}/cards`)).json()) as unknown[]).length).toBe(before + 1);
  });
});
