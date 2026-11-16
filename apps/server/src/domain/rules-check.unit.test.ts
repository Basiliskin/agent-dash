import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { BUILD, backlogCard, context, laterContext, reviewCard } from './fixtures.test.js';
import {
  RULES_CHECK_TEMPLATE,
  RULES_CHECK_TITLE,
  isDocsOnly,
  openRulesCheck,
  planRulesCheck,
  rulesCheckGoal,
  type RulesCheckPlan,
} from './rules-check.js';

const URL = 'https://github.com/owner/repo/pull/7';

/** A Done card in project p1 whose pull request is about to be merged. */
function mergedCard(fields: Partial<Card> = {}): Card {
  return {
    ...reviewCard(),
    id: 'm1',
    title: 'Add route',
    projectId: 'p1',
    column: 'done',
    pullRequestUrl: URL,
    ...fields,
  };
}

function plan(fields: Partial<RulesCheckPlan> = {}): RulesCheckPlan {
  return { merged: mergedCard(), pullRequestUrl: URL, files: ['src/app.ts'], cards: [], chain: BUILD, ...fields };
}

/** The rule check card the first merge makes. */
function firstRulesCheck(): Card {
  const made = planRulesCheck(plan(), context()).changes[0]?.card;
  if (!made) throw new Error('no rule check card');
  return made;
}

describe('isDocsOnly', () => {
  it('is true only when every changed file is Markdown, and false for an unknown list', () => {
    expect(isDocsOnly(['README.md', 'docs/Spec.MD'])).toBe(true);
    expect(isDocsOnly(['README.md', 'src/app.ts'])).toBe(false);
    expect(isDocsOnly([])).toBe(false);
  });
});

describe('rulesCheckGoal', () => {
  it('lists every merged card and asks for a rule with a failing test, or a line saying why none', () => {
    const goal = rulesCheckGoal([
      { cardId: 'a', title: 'First', pullRequestUrl: 'https://x/1' },
      { cardId: 'b', title: 'Second', pullRequestUrl: 'https://x/2' },
    ]);
    expect(goal).toContain('- "First" (card a): https://x/1\n- "Second" (card b): https://x/2');
    expect(goal).toContain('add the rule, with a test that fails on the old pattern');
    expect(goal).toContain('saying why no rule is needed');
  });
});

describe('planRulesCheck', () => {
  it('makes a Backlog card with the build chain, made by the server and linked to the merged card', () => {
    const { outcome, changes } = planRulesCheck(plan(), context());
    const made = changes[0];
    expect(changes).toHaveLength(1);
    expect(made?.card).toMatchObject({
      title: RULES_CHECK_TITLE,
      column: 'backlog',
      projectId: 'p1',
      work: { kind: 'repo', repoPath: '/repo' },
      rulesCheck: { merged: [{ cardId: 'm1', title: 'Add route', pullRequestUrl: URL }] },
    });
    expect(made?.card.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(made?.card.goal).toContain('"Add route" (card m1)');
    expect(made?.events[0]).toMatchObject({
      type: 'card.created',
      actor: { kind: 'server' },
      template: RULES_CHECK_TEMPLATE,
      rulesCheck: { merged: [{ cardId: 'm1' }] },
    });
    expect(outcome).toEqual({ cardId: made?.card.id });
  });

  it('adds a later merge in the same project to the open card, with its goal, instead of making another', () => {
    const open = firstRulesCheck();
    const second = mergedCard({ id: 'm2', title: 'Add page' });

    const { outcome, changes } = planRulesCheck(plan({ merged: second, cards: [open] }), laterContext());

    expect(outcome).toEqual({ cardId: open.id });
    expect(changes).toHaveLength(1);
    const card = changes[0]?.card;
    expect(card?.id).toBe(open.id);
    expect(card?.rulesCheck?.merged.map((m) => m.cardId)).toEqual(['m1', 'm2']);
    expect(card?.goal).toContain('"Add page" (card m2)');
    expect(changes[0]?.events).toEqual([
      expect.objectContaining({
        type: 'card.rules_check_extended',
        cardId: open.id,
        actor: { kind: 'server' },
        merged: { cardId: 'm2', title: 'Add page', pullRequestUrl: URL },
        goal: card?.goal,
      }),
    ]);
  });

  it('extends the open card even when the build chain cannot be read', () => {
    const open = firstRulesCheck();
    const { outcome } = planRulesCheck(plan({ cards: [open], chain: { problem: 'no template' } }), laterContext());
    expect(outcome).toEqual({ cardId: open.id });
  });

  it('skips the merge, saying why, when no card can be made because the build chain cannot be read', () => {
    const { outcome, changes } = planRulesCheck(plan({ chain: { problem: 'No build template' } }), context());
    expect(outcome).toEqual({ skipped: 'No build template' });
    expect(changes).toEqual([]);
  });

  it.each([
    ['a rule check card', { merged: mergedCard({ rulesCheck: { merged: [] } }) }, 'It is a rule check card'],
    [
      'a prevention card',
      { merged: mergedCard({ prevention: { cardId: 'f', taskId: 't', key: 'k' } }) },
      'It is a prevention card',
    ],
    ['an archived project', { project: { name: 'agent-dash', archived: true } }, 'Project agent-dash is archived'],
    ['Markdown only', { files: ['README.md'] }, 'It changed only Markdown files'],
  ] as const)('skips the merge of %s', (_, fields, why) => {
    const { outcome, changes } = planRulesCheck(plan(fields), context());
    expect(outcome).toEqual({ skipped: why });
    expect(changes).toEqual([]);
  });

  it('makes a card with no project for a merged card with none', () => {
    const { projectId, ...noProject } = mergedCard();
    expect(projectId).toBe('p1');
    const made = planRulesCheck(plan({ merged: noProject }), context()).changes[0]?.card;
    expect(made).toBeDefined();
    expect(made).not.toHaveProperty('projectId');
  });

  it('makes a card for a merge in an active project', () => {
    const { changes } = planRulesCheck(plan({ project: { name: 'agent-dash', archived: false } }), context());
    expect(changes).toHaveLength(1);
  });
});

describe('openRulesCheck', () => {
  it('is the same project and repo’s rule check card while it is in Backlog and not deleted', () => {
    const open = firstRulesCheck();
    const merged = mergedCard();
    expect(openRulesCheck([open], merged)).toBe(open);
    expect(openRulesCheck([{ ...open, column: 'ready' }], merged)).toBeUndefined();
    expect(openRulesCheck([{ ...open, away: { kind: 'deleted', at: context().at } }], merged)).toBeUndefined();
    expect(openRulesCheck([{ ...open, projectId: 'p2' }], merged)).toBeUndefined();
    expect(openRulesCheck([{ ...open, work: { kind: 'repo', repoPath: '/other' } }], merged)).toBeUndefined();
    expect(openRulesCheck([{ ...open, work: { kind: 'general' } }], merged)).toBeUndefined();
    expect(openRulesCheck([backlogCard()], merged)).toBeUndefined();
  });
});
