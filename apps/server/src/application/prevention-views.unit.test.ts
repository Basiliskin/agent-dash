import { describe, expect, it } from 'vitest';
import type { Card, FailureAnalysis } from '../domain/card.js';
import { backlogCard } from '../domain/fixtures.test.js';
import { preventionOf } from './prevention-views.js';

const failed: Card = { ...backlogCard(), id: 'f', title: 'Attach files', column: 'needs_review' };
const made: Card = {
  ...backlogCard(),
  id: 'm1',
  title: 'One origin, renamed',
  prevention: { cardId: 'f', taskId: 't', key: 'one-origin' },
};
const gone: Card = { ...made, id: 'm2', away: { kind: 'deleted', at: 'T' } };
const cards = new Map([failed, made, gone].map((c) => [c.id, c]));

const analysis: FailureAnalysis = {
  id: 'a1',
  cardId: 'f',
  taskId: 't',
  agent: 'checker',
  failure: { kind: 'turn_limit', turns: 61, limit: 60 },
  status: 'analysing',
  requestedAt: 'T',
};

describe('preventionOf', () => {
  it('shows nothing for a card with neither a link nor an analysis', () => {
    expect(preventionOf(backlogCard(), [analysis], cards)).toEqual({});
  });

  it('names the failed card a prevention card came from, without its title once it is deleted', () => {
    expect(preventionOf(made, [], cards)).toEqual({
      prevention: { cardId: 'f', taskId: 't', key: 'one-origin', cardTitle: 'Attach files' },
    });
    const orphan = { ...made, prevention: { cardId: 'm2', taskId: 't', key: 'k' } };
    expect(preventionOf(orphan, [], cards).prevention?.cardTitle).toBe('');
  });

  it('lists each analysis: analysing, done with its cards as they are now, or failed with why', () => {
    const done: FailureAnalysis = {
      ...analysis,
      id: 'a2',
      status: 'done',
      result: {
        kind: 'done',
        made: [
          { cardId: 'm1', key: 'one-origin', title: 'One origin' },
          { cardId: 'm2', key: 'gone', title: 'Gone' },
        ],
        dropped: [{ idea: 'Run code', why: 'Unsafe' }],
        costUsd: 0.6,
        base: 'main',
        commit: 'abc',
      },
    };
    const failedRun: FailureAnalysis = {
      ...analysis,
      id: 'a3',
      status: 'failed',
      result: { kind: 'failed', message: 'no network' },
    };
    const costly: FailureAnalysis = {
      ...analysis,
      id: 'a4',
      status: 'failed',
      result: { kind: 'failed', message: 'unreadable', costUsd: 0.2 },
    };
    const other: FailureAnalysis = { ...analysis, id: 'a5', cardId: 'elsewhere' };
    const base = { taskId: 't', agent: 'checker', requestedAt: 'T', made: [], dropped: [] };
    expect(preventionOf(failed, [analysis, done, failedRun, costly, other], cards).preventions).toEqual([
      { ...base, analysisId: 'a1', status: 'analysing' },
      {
        ...base,
        analysisId: 'a2',
        status: 'done',
        made: [{ cardId: 'm1', key: 'one-origin', title: 'One origin, renamed', column: 'backlog' }],
        dropped: [{ idea: 'Run code', why: 'Unsafe' }],
        costUsd: 0.6,
      },
      { ...base, analysisId: 'a3', status: 'failed', message: 'no network' },
      { ...base, analysisId: 'a4', status: 'failed', message: 'unreadable', costUsd: 0.2 },
    ]);
  });
});
