import { describe, expect, it } from 'vitest';
import type { PreventionView } from '@agent-board/events';
import { preventionList, preventionOrigin } from './prevention';

const view = (extra: Partial<PreventionView> = {}): PreventionView => ({
  analysisId: 'a1',
  taskId: 't1',
  agent: 'checker',
  status: 'done',
  requestedAt: '2026-11-16T07:01:31Z',
  made: [],
  dropped: [],
  ...extra,
});

describe('preventionList', () => {
  it('shows nothing on a card with no analysis', () => {
    expect(preventionList({})).toEqual([]);
    expect(preventionList({ preventions: [] })).toEqual([]);
  });

  it('says an analysis is still running', () => {
    expect(preventionList({ preventions: [view({ status: 'analysing' })] })).toEqual([
      { id: 'a1', heading: "Analysing checker's failed task…", made: [], dropped: [] },
    ]);
  });

  it('says why an analysis failed, with what it cost', () => {
    const [row] = preventionList({
      preventions: [view({ status: 'failed', message: 'git fetch failed', costUsd: 0.4 })],
    });
    expect(row?.heading).toBe("The analysis of checker's failed task failed: git fetch failed");
    expect(row?.cost).toBe('analysis cost $0.40');
    const [bare] = preventionList({ preventions: [view({ status: 'failed' })] });
    expect(bare?.heading).toBe("The analysis of checker's failed task failed: no reason given");
    expect(bare?.cost).toBeUndefined();
  });

  it('links the cards made, with their column now, and lists the dropped ideas and why', () => {
    const [row] = preventionList({
      preventions: [
        view({
          costUsd: 0.75,
          made: [
            { cardId: 'c2', key: 'checker-browser-one-origin', title: 'One origin', column: 'backlog' },
            { cardId: 'c3', key: 'checker-role-file-inputs', title: 'File inputs', column: 'done' },
          ],
          dropped: [
            { idea: 'Allow browser_run_code_unsafe', why: 'main denies it on purpose' },
            { idea: 'Keep checker tasks to the browser', key: 'checker-tasks-browser-only', why: 'over the cap of 3' },
            { idea: 'Proxy the server', why: 'already open', duplicateOf: 'c9' },
          ],
        }),
      ],
    });
    expect(row).toEqual({
      id: 'a1',
      heading: "Made 2 prevention cards from checker's failed task",
      cost: 'analysis cost $0.75',
      made: [
        { link: { href: '/cards/c2', text: 'One origin' }, key: 'checker-browser-one-origin', column: 'Backlog' },
        { link: { href: '/cards/c3', text: 'File inputs' }, key: 'checker-role-file-inputs', column: 'Done' },
      ],
      dropped: [
        { text: 'Allow browser_run_code_unsafe', why: 'main denies it on purpose' },
        { text: 'Keep checker tasks to the browser (checker-tasks-browser-only)', why: 'over the cap of 3' },
        {
          text: 'Proxy the server',
          why: 'already open',
          duplicateOf: { href: '/cards/c9', text: 'duplicate of this card' },
        },
      ],
    });
  });

  it('counts one card, or none', () => {
    const one = view({ made: [{ cardId: 'c2', key: 'k', title: 'T', column: 'backlog' }] });
    expect(preventionList({ preventions: [one] })[0]?.heading).toBe(
      "Made 1 prevention card from checker's failed task",
    );
    expect(preventionList({ preventions: [view()] })[0]?.heading).toBe(
      "No prevention card made from checker's failed task",
    );
  });
});

describe('preventionOrigin', () => {
  it('links a prevention card to the card it was made for', () => {
    expect(preventionOrigin({ prevention: { cardId: 'c1', cardTitle: 'Check it', taskId: 't1', key: 'k' } })).toEqual({
      href: '/cards/c1',
      text: 'Prevention for Check it',
    });
  });

  it('shows no link when the failed card was deleted', () => {
    expect(preventionOrigin({ prevention: { cardId: 'c1', cardTitle: '', taskId: 't1', key: 'k' } })).toEqual({
      text: 'Prevention for a deleted card',
    });
  });

  it('has nothing for other cards', () => {
    expect(preventionOrigin({})).toBeUndefined();
  });
});
