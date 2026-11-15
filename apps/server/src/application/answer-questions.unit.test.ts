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

const handler = (app: FakeApp) => new AnswerQuestionsHandler(app.cards, app.launcher, app.policy);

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
