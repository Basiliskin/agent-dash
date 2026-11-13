import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { buildRejectionPrompt, buildResumePrompt, buildTaskPrompt } from './task-prompt.js';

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

describe('buildRejectionPrompt', () => {
  it('gives the agent the comment and asks for a new handoff note', () => {
    const prompt = buildRejectionPrompt('  Use other words. ');
    expect(prompt).toContain('rejected it with this comment:\n\nUse other words.\n');
    expect(prompt).toContain('never push');
    expect(prompt).toContain('covers all the work on this task so far');
    expect(prompt.endsWith('## Risks')).toBe(true);
  });
});

describe('buildResumePrompt', () => {
  it('tells the agent to check where it left off', () => {
    expect(buildResumePrompt()).toMatch(/^You were interrupted\. Check git status[\s\S]*## Risks$/);
  });
});
