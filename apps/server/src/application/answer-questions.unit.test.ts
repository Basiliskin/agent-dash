import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { AnswerQuestionsCommand, AnswerQuestionsHandler } from './answer-questions.js';
import { KillTaskCommand, KillTaskHandler } from './control-task.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';

const ASK = '## Questions\n1. Slim sidebar? For example icons only.\nRecommended: No';
const RULES = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's', worktreePath: '/w', branch: 'b' }),
  reportWritten: false,
};

/** A card whose builder asked one question and waits on the answer. */
function asking(app: FakeApp): Card {
  const { cards, launcher } = app;
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const created = cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, cards.context()),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  return cards.save(finishTask(running, { kind: 'succeeded', resultText: ASK }, cards.context(), RULES));
}

/** A card moved to Ready, waiting for a slot. */
function ready(app: FakeApp, title: string): string {
  const { cards } = app;
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const created = cards.save(
    createCard({ title, goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, cards.context()),
  );
  return cards.save(moveCardToReady(created, cards.context())).id;
}

const handler = (app: FakeApp) => new AnswerQuestionsHandler(app.cards, app.scheduler, app.policy, app.attachments);

describe(AnswerQuestionsHandler.name, () => {
  it('continues the asking task’s own session with the answers', async () => {
    const app = fakeApp();
    const card = asking(app);
    const view = await handler(app).execute(new AnswerQuestionsCommand(card.id, ['Yes, slim']));
    await settle();
    expect(view.column).toBe('running');
    expect(app.store.events.slice(-2).map((e) => e.type)).toEqual(['card.questions_answered', 'task.resumed']);
    expect(app.runner.started[0]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[0]?.spec.prompt).toContain('Answer: Yes, slim');
  });

  it('writes the answers’ files and lists them in the session’s next input', async () => {
    const app = fakeApp();
    const card = asking(app);
    const file = { number: 1, name: 'menu.png', mediaType: 'image/png', bytes: new Uint8Array([7]) };
    await handler(app).execute(new AnswerQuestionsCommand(card.id, ['Like [image 1]'], [file]));
    await settle();
    expect(app.attachmentFiles.saved.has(`/attachments/${card.id}/1-menu.png`)).toBe(true);
    expect(app.store.get(card.id)?.attachments).toEqual([
      { number: 1, name: 'menu.png', mediaType: 'image/png', size: 1, taskId: card.tasks[0]?.id },
    ]);
    expect(app.runner.started[0]?.spec.prompt).toContain(`[image 1] menu.png: /attachments/${card.id}/1-menu.png`);
  });

  it('holds the answers while another card of its one-at-a-time project runs, though a slot is free', async () => {
    const app = fakeApp();
    const project = app.projects.setOneAtATime(
      (await app.projects.create({ name: 'solo', description: '', folder: '/repo' })).id,
      true,
    );
    const asked = asking(app);
    const card = app.cards.save({ card: { ...asked, projectId: project.id }, events: [] });
    const other = app.cards.load(ready(app, 'A'));
    app.cards.save({ card: { ...other, projectId: project.id }, events: [] });
    app.scheduler.fill();
    await settle();

    await handler(app).execute(new AnswerQuestionsCommand(card.id, ['Yes, slim']));
    await settle();

    expect(app.store.get(card.id)?.tasks[0]).toMatchObject({ status: 'paused', heldStart: { kind: 'resume' } });
    expect(app.scheduler.capacity().running).toBe(1);
  });

  it('holds the answers until a slot frees when every slot is taken, then resumes ahead of Ready cards', async () => {
    const app = fakeApp();
    const card = asking(app);
    const others = ['A', 'B', 'C'].map((title) => ready(app, title));
    app.scheduler.fill();
    await settle();

    const view = await handler(app).execute(new AnswerQuestionsCommand(card.id, ['Yes, slim']));
    await settle();
    expect(view.column).toBe('running');
    expect(app.store.get(card.id)?.tasks[0]).toMatchObject({ status: 'paused', heldStart: { kind: 'resume' } });
    expect(app.store.events.at(-1)).toMatchObject({ type: 'task.held', from: 'running', to: 'paused' });
    expect(app.runner.started).toHaveLength(2);
    expect(app.scheduler.capacity().running).toBe(2);

    app.runner.started[0]?.listener.onExit({ code: 1 });
    await settle();
    expect(app.store.get(card.id)?.tasks[0]).not.toHaveProperty('heldStart');
    expect(app.store.get(others[2] ?? '')?.column).toBe('ready');
    expect(app.runner.started[2]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[2]?.spec.prompt).toContain('Answer: Yes, slim');
  });

  it('refuses answers on a card past its cost limit', async () => {
    const app = fakeApp();
    const card = asking(app);
    const taskId = card.tasks[0]?.id ?? '';
    app.log.append({
      cardId: card.id,
      taskId,
      at: 'now',
      raw: '',
      summaries: [{ kind: 'result', text: 'x', costUsd: 6 }],
    });
    await expect(handler(app).execute(new AnswerQuestionsCommand(card.id, ['No']))).rejects.toThrow('cost limit');
    expect(app.runner.started).toHaveLength(0);
  });
});

describe('killing a task that asks', () => {
  it('fails it without stopping a session, since none runs', async () => {
    const app = fakeApp();
    const card = asking(app);
    const view = await new KillTaskHandler(app.cards, app.runner, app.scheduler).execute(new KillTaskCommand(card.id));
    expect(view.column).toBe('needs_review');
    expect(app.runner.stopped).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.status).toBe('failed');
  });
});
