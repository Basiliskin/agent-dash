import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { buildRejectionPrompt, buildResumePrompt, buildTaskPrompt } from './task-prompt.js';

const task = { id: 't1', agent: 'builder', title: 'Add route', status: 'pending' } as const;
const card: Card = {
  id: 'c1',
  title: 'Add route',
  goal: '  Add GET /health.  ',
  work: { kind: 'repo', repoPath: '/r' },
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

describe('buildTaskPrompt in a project', () => {
  it('names the project before the card, with its description as background when it has one', () => {
    const project = { name: 'tiny-shop', description: 'A cart service; tests use node --test.', folder: '/r' };
    expect(buildTaskPrompt({ card, task, role: 'Role.', project })).toContain(
      'Role.\n\n# Project: tiny-shop\n\nA cart service; tests use node --test.\n\n# Card: Add route\n',
    );
    expect(buildTaskPrompt({ card, task, role: 'Role.', project: { ...project, description: '' } })).toContain(
      'Role.\n\n# Project: tiny-shop\n\n# Card: Add route\n',
    );
  });
});

describe('buildTaskPrompt in a chain', () => {
  const note = { done: 'Found the bug', found: 'Old API', left: 'Fix it', risks: 'None' };
  const chain: Card = {
    ...card,
    tasks: [
      { id: 'a', agent: 'investigator', title: 'Look', status: 'done', handoffNote: note },
      { id: 'x', agent: 'planner', title: 'Skipped', status: 'cancelled' },
      { id: 'b', agent: 'builder', title: 'Fix', status: 'running' },
      { id: 'c', agent: 'reviewer', title: 'Review', status: 'pending' },
    ],
  };

  it('shows the chain, this task’s place, earlier handoff notes and how to propose plan edits', () => {
    const prompt = buildTaskPrompt({
      card: chain,
      task: { ...chain.tasks[2], id: 'b' } as Card['tasks'][number],
      role: 'Role',
    });
    expect(prompt).toContain(
      '1. investigator: Look (done)\n2. planner: Skipped (cancelled)\n3. builder: Fix ← you\n4. reviewer: Review\n',
    );
    expect(prompt).toContain(
      '## Handoff from investigator: Look\n\nDone: Found the bug\nFound: Old API\nLeft: Fix it\nRisks: None',
    );
    expect(prompt).toContain('## Plan edits');
  });

  it('leaves out notes of later tasks and of tasks without one', () => {
    const first = buildTaskPrompt({
      card: chain,
      task: { id: 'a', agent: 'investigator', title: 'Look', status: 'running' },
      role: 'R',
    });
    expect(first).not.toContain('## Handoff from');
    const bare: Card = {
      ...chain,
      tasks: chain.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status })),
    };
    expect(
      buildTaskPrompt({
        card: bare,
        task: { id: 'c', agent: 'reviewer', title: 'Review', status: 'running' },
        role: 'R',
      }),
    ).not.toContain('## Handoff from');
  });
});

describe('buildRejectionPrompt', () => {
  it('gives the agent the comment and asks for a new handoff note', () => {
    const prompt = buildRejectionPrompt('  Use other words. ', 'repo');
    expect(prompt).toContain('rejected it with this comment:\n\nUse other words.\n');
    expect(prompt).toContain('never push');
    expect(prompt).toContain('covers all the work on this task so far');
    expect(prompt.endsWith('## Risks')).toBe(true);
  });
});

describe('buildResumePrompt', () => {
  it('tells the agent to check where it left off', () => {
    expect(buildResumePrompt('repo')).toMatch(/^You were interrupted\. Check git status[\s\S]*## Risks$/);
  });
});

describe('prompts for general work', () => {
  const general: Card = { ...card, work: { kind: 'general' } };

  it('works in the card’s folder without git and asks for REPORT.md, overriding the role', () => {
    const prompt = buildTaskPrompt({ card: general, task, role: 'Run the tests and commit.' });
    expect(prompt).toContain('# Working without a repo');
    expect(prompt).toContain('do not commit, do not use git');
    expect(prompt).toContain('REPORT.md');
    expect(prompt).not.toContain('on the current branch');
  });

  it('keeps rejected and interrupted work in the folder, not in git', () => {
    expect(buildRejectionPrompt('More', 'general')).toContain('updating the files in this folder');
    expect(buildResumePrompt('general')).toMatch(/^You were interrupted\. Check the files you already wrote/);
  });
});
