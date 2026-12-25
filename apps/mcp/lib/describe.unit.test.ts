import { describe, expect, it } from 'vitest';
import type { AgentView, CardReviewView, ProjectView, TemplateView } from '@agent-board/events';
import {
  actions,
  describeCard,
  describeChoices,
  describeDone,
  describeNeedsYou,
  describeTiles,
  shortId,
} from './describe.js';
import { detail, tile } from './fixtures.test.js';

const review = (reason: CardReviewView['reason'], extra: Partial<CardReviewView> = {}): CardReviewView => ({
  reason,
  summary: 'Why it stopped',
  ...extra,
});

describe('describeTiles, describeNeedsYou, shortId and describeDone', () => {
  const tiles = [tile('aaaaaaaa', 'running'), tile('bbbbbbbb', 'needs_review', { review: review('questions') })];

  it('lists every card with its column and why it waits', () => {
    expect(describeTiles(tiles)).toBe(
      '- aaaaaaaa Card aaaaaaaa [Running]\n- bbbbbbbb Card bbbbbbbb [Needs review: Questions]',
    );
    expect(describeTiles([])).toBe('No cards.');
  });

  it('lists only the cards waiting on the user, each with its summary', () => {
    expect(describeNeedsYou(tiles)).toBe('- bbbbbbbb Card bbbbbbbb [Needs review: Questions]\n  Why it stopped');
    expect(describeNeedsYou([tile('c', 'needs_review')])).toBe('- c-0000-0 Card c [Needs review]');
    expect(describeNeedsYou([tiles[0] ?? tile('a', 'done')])).toBe('Nothing needs you.');
  });

  it('names a card by the start of its id, and says where an action left it', () => {
    expect(shortId('3d9bdf6d-e09c-4ff6')).toBe('3d9bdf6d');
    expect(
      describeDone('Sent back', { id: '3d9bdf6d-e09c', title: 'T', column: 'running', work: 'repo', chain: [] }),
    ).toBe('Sent back: T (3d9bdf6d) is in Running.');
  });
});

describe('describeCard', () => {
  it('shows the goal, cost, tasks and last handoff note of a running card', () => {
    expect(describeCard(detail({ pullRequestUrl: 'https://pr' }))).toBe(
      [
        'Remove an item (abc12345-0000-0000) in Running',
        'Goal: Add removeItem',
        'Cost: $0.50 of $5.00',
        'Pull request: https://pr',
        'Tasks:',
        '1. builder: Build it (done)',
        '2. reviewer: Review it (pending)',
        'Last handoff note, from builder:',
        'Done: Added it',
        'Found: Nothing',
        'Left: Nothing',
        'Risks: None',
      ].join('\n'),
    );
  });

  it('shows a card with no handoff note yet', () => {
    expect(describeCard(detail({ tasks: [] }))).not.toContain('handoff');
  });

  it('shows why a card waits and everything that answers it', () => {
    const text = describeCard(
      detail({
        column: 'needs_review',
        proposal: { taskId: 't2', agent: 'reviewer', edits: [{ description: 'Add builder', reason: 'cents' }] },
        review: review('blocking_findings', {
          blocking: { agent: 'reviewer', findings: ['cart.js:18 removes the wrong item'], comment: 'c' },
          questions: [
            { text: 'Which?', recommended: 'A', alternatives: ['B'] },
            { text: 'Why?', recommended: 'C' },
          ],
          replies: [{ action: 'send_back', text: 'Fix it' }],
          sendBackDraft: {
            id: 'd',
            status: 'written',
            requestedAt: '2026-12-04T00:00:00.000Z',
            comment: 'Do X',
            costUsd: 0,
          },
        }),
      }),
    );
    expect(text).toContain(
      [
        'Waits on you: Blocking findings: Why it stopped',
        'Blocking findings:',
        '1. cart.js:18 removes the wrong item',
        'Questions:',
        '1. Which? (recommended: A; or: B)',
        '2. Why? (recommended: C)',
        'Proposed plan edits:',
        '- Add builder: cents',
        'The agent suggests:',
        '- send_back: Fix it',
        'Send-back comment the board wrote: Do X',
        'You can: send_back (with the findings), approve (goes on despite them)',
      ].join('\n'),
    );
    expect(describeCard(detail({ review: review('chain_finished') }))).toContain('You can: approve, send_back');
    const noted = review('review_notes', { notes: { agent: 'reviewer', notes: ['A weak name'] } });
    expect(describeCard(detail({ column: 'needs_review', review: noted }))).toContain(
      'Waits on you: Review notes: Why it stopped\nReview notes:\n1. A weak name',
    );
    const setUp = review('chain_finished', {
      settings: { toolchains: [], services: ['mysql'], reviewSteps: ['reviewer'], strictness: 'strict' },
    });
    expect(describeCard(detail({ column: 'needs_review', review: setUp }))).toContain(
      'Approving sets the project’s settings:\n- Toolchains: none\n- Services: mysql\n- Review steps: reviewer\n- Strictness: strict',
    );
    const unchanged = review('chain_finished', { settings: { toolchains: ['rust'], reviewSteps: [] } });
    expect(describeCard(detail({ column: 'needs_review', review: unchanged }))).toContain(
      '- Toolchains: rust\n- Review steps: none\n- Strictness: unchanged',
    );
  });
});

describe('actions', () => {
  const room = { costUsd: 1, costLimitUsd: 5 };

  it('leaves finishing a card that made no changes to the board', () => {
    const finish = 'finish it without changes, on the board only';
    expect(actions(room, review('chain_finished', { noChanges: true }))).toEqual(['send_back', finish]);
    expect(actions({ costUsd: 6, costLimitUsd: 5 }, review('review_notes', { noChanges: true }))[0]).toBe(finish);
  });

  it('offers the tools that answer each kind of stop', () => {
    expect(actions(room, review('plan_edit'))).toEqual(['approve (applies the plan edits)', 'send_back (drops them)']);
    expect(actions(room, review('task_failed'))).toEqual(['send_back']);
    expect(actions(room, review('task_failed', { fixable: true }))).toEqual(['ask_to_fix', 'send_back']);
    expect(actions(room, review('resume_failed'))).toEqual(['send_back']);
    expect(actions(room, review('questions'))).toEqual(['answer_questions']);
    expect(actions(room, review('review_notes'))).toEqual([
      'approve (goes on, the notes noted)',
      'send_back (with the notes you want fixed)',
    ]);
    expect(actions(room, review('checkpoint'))).toEqual([
      'approve (with a note, passes the checkpoint)',
      'stop_at_checkpoint (with a note)',
      'send_back',
    ]);
  });

  it('leaves out anything that runs the agent again once the card is over its cost limit', () => {
    expect(actions({ costUsd: 5, costLimitUsd: 5 }, review('checkpoint'))).toEqual([
      'approve (with a note, passes the checkpoint)',
      'stop_at_checkpoint (with a note)',
      'nothing that runs the agent again: the card is over its cost limit, raise it on the board',
    ]);
  });
});

describe('describeChoices', () => {
  it('lists the open projects, the templates with their chains, and the agents', () => {
    const projects = [
      { id: 'p1', name: 'Shop', folder: '/r/shop', archived: false },
      { id: 'p2', name: 'Old', folder: '/r/old', archived: true },
    ] as ProjectView[];
    const templates = [
      { name: 'build', summary: 'Build and review', tasks: [{ agent: 'builder' }, { agent: 'reviewer' }] },
    ];
    const agents = [{ name: 'builder', summary: 'Writes code' }] as AgentView[];
    expect(describeChoices(projects, templates as TemplateView[], agents)).toBe(
      [
        'Projects:',
        '- Shop (p1): /r/shop',
        'Templates:',
        '- build: Build and review (builder > reviewer)',
        'Agents:',
        '- builder: Writes code',
      ].join('\n'),
    );
  });
});
