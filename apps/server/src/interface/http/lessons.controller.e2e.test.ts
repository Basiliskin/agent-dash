// Lessons end to end: a rejection asks for one, the fake claude drafts it, and the user accepts, sets aside or
// redrafts it. Accepting writes role.md in the test's copy of the agents folder.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, LessonView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { LessonsController } from './lessons.controller.js';

let booted: BootedApp;
let originalRole: string;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0' });
  originalRole = role();
});

// The fake drafter always proposes the same role.md, so each test starts from the original one.
beforeEach(() => {
  writeFileSync(rolePath(), originalRole);
});

afterAll(async () => {
  await booted.app.close();
});

const post = (path: string, body?: unknown) =>
  fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 300; i += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`never reached the expected state: ${JSON.stringify(await read()).slice(0, 600)}`);
}

const card = async (id: string) => (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
const lessons = async () => (await (await fetch(`${booted.url}/lessons`)).json()) as LessonView[];

/** Runs a builder card to review, rejects it asking for a lesson, and waits for the draft. */
async function proposedLesson(): Promise<LessonView> {
  const created = (await (
    await post('/cards', { title: 'Hello', goal: 'Add GET /hello', agent: 'builder' })
  ).json()) as CardSummaryView;
  await post(`/cards/${created.id}/ready`);
  await until(
    () => card(created.id),
    (c) => c.column === 'needs_review',
  );
  await post(`/cards/${created.id}/reject`, { comment: 'Run the tests first', lesson: true });
  const all = await until(lessons, (ls) => ls.some((l) => l.cardId === created.id && l.status === 'proposed'));
  await until(
    () => card(created.id),
    (c) => c.column === 'needs_review',
  );
  const lesson = all.find((l) => l.cardId === created.id);
  if (!lesson) throw new Error('no lesson for the card');
  return lesson;
}

const rolePath = () => join(booted.agentsDir, 'builder', 'role.md');
const role = () => readFileSync(rolePath(), 'utf8');

describe(LessonsController.name, () => {
  it('accepts a drafted lesson: role.md now holds the proposal', async () => {
    const lesson = await proposedLesson();
    const response = await post(`/lessons/${lesson.id}/accept`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: lesson.id, status: 'accepted' });
    expect(role()).toBe(lesson.draft?.kind === 'proposed' ? lesson.draft.role : 'no draft');
    expect((await post(`/lessons/${lesson.id}/accept`)).status).toBe(409);
  });

  it('refuses to accept after role.md changed by hand, then drafts again and sets the lesson aside', async () => {
    const lesson = await proposedLesson();
    writeFileSync(rolePath(), 'Edited by hand.\n');
    const refused = await post(`/lessons/${lesson.id}/accept`);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { message: string }).message).toContain('changed since this lesson was drafted');
    expect(role()).toBe('Edited by hand.\n');

    expect(await (await post(`/lessons/${lesson.id}/redraft`)).json()).toMatchObject({ status: 'drafting' });
    const redrafted = await until(lessons, (ls) => ls.some((l) => l.id === lesson.id && l.status === 'proposed'));
    expect(redrafted.find((l) => l.id === lesson.id)?.draft).toMatchObject({ baseRole: 'Edited by hand.\n' });

    expect(await (await post(`/lessons/${lesson.id}/discard`)).json()).toMatchObject({ status: 'discarded' });
    expect(role()).toBe('Edited by hand.\n');
  });

  it('answers 404 for an unknown lesson', async () => {
    expect((await post('/lessons/nope/discard')).status).toBe(404);
  });
});
