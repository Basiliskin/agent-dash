import { describe, expect, it } from 'vitest';
import type { Card, Task } from '../domain/card.js';
import { checkpointCard } from '../domain/fixtures.test.js';
import { toTaskView } from './task-view.js';

const OPENS = '## Done\nBuilt it.\nTry it: `open demo.html`\n## Found\nx\n## Left\nx\n## Risks\nx';

function first(card: Card): Task {
  const [task] = card.tasks;
  if (!task) throw new Error('The card has no task');
  return task;
}

describe('toTaskView', () => {
  it('names the prototype a task built when its agent changes files', () => {
    const card = checkpointCard(undefined, OPENS);
    expect(toTaskView(card, first(card), () => true)).toMatchObject({ branch: 'task/t', prototype: 'demo.html' });
    expect(toTaskView(card, first(card), () => false)).not.toHaveProperty('prototype');
  });
});
