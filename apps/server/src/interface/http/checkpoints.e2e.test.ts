// Checkpoints end to end: a template's checkpoint stops the card for the user although tasks remain; approving needs
// a note and starts the next task from the default branch, and Stop here ends the card, cancelling the rest. A task a
// plan edit adds for an agent that stops by default is a checkpoint too.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  const templates = mkdtempSync(join(tmpdir(), 'board-templates-'));
  const tasks = [
    { agent: 'builder', title: 'Prototype it', checkpoint: true },
    { agent: 'builder', title: 'Build it' },
    { agent: 'reviewer', title: 'Review it' },
  ];
  writeFileSync(join(templates, 'prototype.json'), JSON.stringify({ summary: 'Try it first', tasks }));
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '10', AGENT_BOARD_TEMPLATES_DIR: templates });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function waitFor(id: string, until: (card: CardDetailView) => boolean): Promise<CardDetailView> {
  for (let i = 0; i < 300; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (until(card)) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached the expected state`);
}

async function atCheckpoint(): Promise<CardDetailView> {
  vi.stubEnv('FAKE_CLAUDE_COMMIT', '1');
  const created = await send('POST', '/cards', { title: 'Try', goal: 'Try a layout', template: 'prototype' });
  const card = (await created.json()) as CardSummaryView;
  await send('POST', `/cards/${card.id}/ready`);
  return waitFor(card.id, (c) => c.column === 'needs_review');
}

const statuses = (card: CardDetailView): string => card.tasks.map((t) => t.status).join(' ');

describe('a card with a checkpoint', () => {
  it('stops after the checkpoint, then with a note starts the next task from the default branch', async () => {
    const card = await atCheckpoint();
    expect(statuses(card)).toBe('done pending pending');
    expect(card.tasks[0]?.checkpoint).toBe('fresh');

    const noNote = await send('POST', `/cards/${card.id}/approve`);
    expect(noNote.status).toBe(409);
    expect(await noNote.json()).toMatchObject({ message: 'A checkpoint needs a note saying what you decided' });

    const pick = { number: 1, name: 'pick.png', mediaType: 'image/png', data: Buffer.from([1, 2]).toString('base64') };
    const passed = await send('POST', `/cards/${card.id}/approve`, {
      note: 'Go with this layout, see [image 1]',
      attachments: [pick],
    });
    expect(((await passed.json()) as CardSummaryView).column).toBe('running');
    const reviewed = await waitFor(
      card.id,
      (c) => c.column === 'needs_review' && c.tasks.every((t) => t.status === 'done'),
    );

    const [prototype, build] = reviewed.tasks;
    expect(prototype?.checkpointPassed).toMatchObject({
      note: 'Go with this layout, see [image 1]',
      recordBranch: prototype?.branch,
    });
    expect(reviewed.attachments).toEqual([
      { number: 1, name: 'pick.png', mediaType: 'image/png', size: 2, taskId: prototype?.id },
    ]);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: booted.repo, encoding: 'utf8' }).trim();
    // The build branched from the default branch: only its own commit is beyond main, not the prototype's too.
    expect(git('rev-list', '--count', `main..${String(build?.branch)}`)).toBe('1');
    expect(git('rev-list', '--count', `main..${String(prototype?.branch)}`)).toBe('1');
  });

  it('stops at the checkpoint with a note and its files, cancelling the rest of the chain', async () => {
    const card = await atCheckpoint();
    const why = { number: 1, name: 'why.txt', mediaType: 'text/plain', data: Buffer.from('slow').toString('base64') };
    const stopped = await send('POST', `/cards/${card.id}/stop`, { note: 'Not worth building', attachments: [why] });
    expect(((await stopped.json()) as CardSummaryView).column).toBe('done');
    const done = await waitFor(card.id, (c) => c.column === 'done');
    expect(statuses(done)).toBe('done cancelled cancelled');
    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    const entry = trace.find((e) => e.type === 'card.stopped_at_checkpoint');
    expect(entry?.text).toBe(
      `Stopped at the checkpoint: Not worth building. Its work is kept on ${String(done.tasks[0]?.branch)}`,
    );
    expect(entry?.attachments).toEqual([{ number: 1, name: 'why.txt', mediaType: 'text/plain', size: 4 }]);
    const file = await fetch(`${booted.url}/cards/${card.id}/attachments/1`);
    expect(await file.text()).toBe('slow');
    expect((await send('POST', `/cards/${card.id}/stop`, { note: 'Again' })).status).toBe(409);
  });
});

describe('a plan edit that adds a task for an agent that stops by default', () => {
  it('makes the new task a checkpoint, so the card stops after it', async () => {
    const file = join(booted.agentsDir, 'builder', 'agent.json');
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(original) as object), checkpoint: true }));
    try {
      vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'plan-edits.jsonl');
      const tasks = [
        { agent: 'builder', title: 'Build it' },
        { agent: 'reviewer', title: 'Review it' },
      ];
      const created = (await (await send('POST', '/cards', { title: 'Docs', goal: 'Add docs', tasks })).json()) as {
        id: string;
      };
      await send('POST', `/cards/${created.id}/ready`);
      await waitFor(created.id, (c) => c.proposal !== undefined);
      vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'success.jsonl');
      await send('POST', `/cards/${created.id}/approve`);
      const stopped = await waitFor(created.id, (c) => c.column === 'needs_review' && c.tasks[1]?.status === 'done');
      expect(statuses(stopped)).toBe('done done pending');
      expect(stopped.tasks[1]).toMatchObject({ title: 'Write the docs', checkpoint: 'fresh' });
      expect(stopped.review).toMatchObject({ reason: 'checkpoint' });
    } finally {
      writeFileSync(file, original);
    }
  });
});
