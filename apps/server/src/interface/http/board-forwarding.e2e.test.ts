// The board forwards /api to the server (docs/adr/0006). This builds the real board, pointed at a booted server, into
// its own folder so it does not clash with a running board, and calls the server only through the board.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { CardSummaryView, LiveItem } from '@agent-board/events';
import { rawGet, watchLive } from '../../test-support/http-client.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { FOREIGN_HOST_MESSAGE } from './host-check.js';

const REPO = join(import.meta.dirname, '../../../../..');
const BOARD_DIR = join(REPO, 'apps/board');
const NEXT_BIN = join(REPO, 'node_modules/next/dist/bin/next');
// A build rewrites next-env.d.ts to point at its own folder; it is put back as it was.
const NEXT_ENV = join(BOARD_DIR, 'next-env.d.ts');

let booted: BootedApp;
let board: ChildProcess | undefined;
let boardUrl: string;
let boardPort: number;
const distDir = `.next-e2e-${String(process.pid)}`;
const nextEnvBefore = existsSync(NEXT_ENV) ? readFileSync(NEXT_ENV, 'utf8') : undefined;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === 'object' && address !== null ? address.port : 0);
      });
    });
  });
}

/** Starts the built board and resolves once it says it is ready. */
function startBoard(env: NodeJS.ProcessEnv): Promise<ChildProcess> {
  const child = spawn(process.execPath, [NEXT_BIN, 'start', '-H', '127.0.0.1', '-p', String(boardPort)], {
    cwd: BOARD_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const output: string[] = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
      output.push(line);
      if (line.includes('Ready')) resolve(child);
    });
    child.on('exit', (code) => {
      reject(new Error(`the board stopped with ${String(code)}:\n${output.join('\n')}`));
    });
  });
}

beforeAll(async () => {
  // Each session line comes 400 ms after the last, so lines held back and sent together would show.
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '400' });
  boardPort = await freePort();
  boardUrl = `http://127.0.0.1:${String(boardPort)}`;
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    AGENT_BOARD_SERVER_PORT: new URL(booted.url).port,
    AGENT_BOARD_BOARD_DIST: distDir,
  };
  // Next fixes where /api goes when the board is built, so it is built now that the server's port is known.
  execFileSync(process.execPath, [NEXT_BIN, 'build'], { cwd: BOARD_DIR, env, stdio: 'ignore' });
  board = await startBoard(env);
}, 180_000);

afterAll(async () => {
  board?.kill();
  await booted.app.close();
  rmSync(join(BOARD_DIR, distDir), { recursive: true, force: true });
  if (nextEnvBefore === undefined) rmSync(NEXT_ENV, { force: true });
  else writeFileSync(NEXT_ENV, nextEnvBefore);
});

async function createCard(): Promise<CardSummaryView> {
  const response = await fetch(`${boardUrl}/api/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Through the board', goal: 'Add GET /hello' }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CardSummaryView;
}

describe('the board forwarding /api to the server', () => {
  it('passes a card’s live events on as they happen', async () => {
    const card = await createCard();
    const { contentType, timed } = await watchLive(
      `${boardUrl}/api/cards/${card.id}/live`,
      (items: LiveItem[]) => items.some((i) => i.type === 'card_changed' && i.column === 'needs_review'),
      () => fetch(`${boardUrl}/api/cards/${card.id}/ready`, { method: 'POST' }),
    );
    expect(contentType).toContain('text/event-stream');
    const lines = timed.filter((t) => t.item.type === 'session_lines');
    const kinds = lines.flatMap((t) => (t.item.type === 'session_lines' ? t.item.lines.map((l) => l.kind) : []));
    expect(kinds).toEqual([
      'init',
      'assistant_text',
      'tool_call',
      'tool_result',
      'tool_call',
      'tool_result',
      'rate_limit',
      'result',
    ]);
    // Held back and sent at the end, they would all arrive together; as they happen, they arrive spread out.
    const arrivals = lines.map((t) => t.at);
    const gaps = arrivals.slice(1).map((at, n) => at - (arrivals[n] ?? at));
    expect((arrivals.at(-1) ?? 0) - (arrivals[0] ?? 0)).toBeGreaterThan(2000);
    expect(gaps.filter((gap) => gap > 200).length).toBeGreaterThanOrEqual(5);
  }, 60_000);

  it('passes the host it was sent to on, so the server refuses a foreign one (DNS rebinding)', async () => {
    const answer = await rawGet(`${boardUrl}/api/cards`, { host: `evil.example:${String(boardPort)}` });
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(FOREIGN_HOST_MESSAGE);
  });

  it('refuses a foreign host even when the request claims a local forwarded host', async () => {
    const answer = await rawGet(`${boardUrl}/api/cards`, {
      host: `evil.example:${String(boardPort)}`,
      'x-forwarded-host': 'localhost',
    });
    expect(answer.status).toBe(403);
  });

  it('answers the board’s pages and its /api on localhost', async () => {
    expect((await rawGet(`${boardUrl}/`, { host: `localhost:${String(boardPort)}` })).status).toBe(200);
    expect((await rawGet(`${boardUrl}/api/cards`, { host: `localhost:${String(boardPort)}` })).status).toBe(200);
  });
});
