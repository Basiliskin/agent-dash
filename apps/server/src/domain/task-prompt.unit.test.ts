import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { buildTaskPrompt } from './task-prompt.js';

const task = { id: 't1', agent: 'builder', title: 'Add route', status: 'pending' } as const;
const card: Card = {
  id: 'c1',
  title: 'Add route',
  goal: '  Add GET /health.  ',
  repoPath: '/r',
  column: 'ready',
  tasks: [task],
};

describe('buildTaskPrompt', () => {
  it('starts with the role, then the card, then the rules and the handoff headings', () => {
    const prompt = buildTaskPrompt({ card, task, role: 'You are a careful builder.\n' });
    expect(prompt.startsWith('You are a careful builder.\n\n# Card: Add route\n\nAdd GET /health.\n')).toBe(true);
    expect(prompt).toContain('You are the builder for this card.');
    expect(prompt).toContain('Never push.');
    expect(prompt.endsWith('## Done\n## Found\n## Left\n## Risks')).toBe(true);
  });
});
