import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask } from '../domain/card.js';
import { fakeApp } from './fakes.test.js';
import { TaskLauncher } from './task-launcher.js';

describe(TaskLauncher.name, () => {
  it('prepares a worktree and a prompt built from the agent role and the card', async () => {
    const { launcher, cards } = fakeApp();
    const card = createCard({ title: 'T', goal: 'Do it', repoPath: '/repo', agent: 'builder' }, cards.context()).card;
    const task = nextTask(card);

    const prepared = await launcher.prepare(card, task, 'session-1');

    expect(prepared.workspace).toEqual({
      sessionId: 'session-1',
      worktreePath: `/wt/${task.id}`,
      branch: `task/${task.id}`,
    });
    expect(prepared.prompt.startsWith('Role of builder.\n\n# Card: T\n\nDo it')).toBe(true);
  });

  it('starts the session with a listener that records lines and finishes the task', async () => {
    const app = fakeApp();
    const { launcher, cards, runner, store, log } = app;
    const card = cards.save(
      moveCardToReady(
        cards.save(createCard({ title: 'T', goal: 'G', repoPath: '/r', agent: 'builder' }, cards.context())),
        cards.context(),
      ),
    );
    const task = nextTask(card);
    const prepared = await launcher.prepare(card, task, 'session-1');

    launcher.run(card, task, prepared);

    expect(runner.started[0]?.spec).toEqual({
      cardId: card.id,
      taskId: task.id,
      agent: 'builder',
      sessionId: 'session-1',
      worktreePath: `/wt/${task.id}`,
      prompt: prepared.prompt,
    });
    runner.started[0]?.listener.onLine('{"type":"system","subtype":"init","model":"m"}');
    expect(log.lines.map((l) => l.text)).toEqual(['Session started with m']);
    expect(store.events.at(-1)?.type).toBe('card.moved_to_ready');
  });
});
