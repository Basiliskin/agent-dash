import { describe, expect, it } from 'vitest';
import type { LimitSource } from '@agent-board/events';
import {
  AGENT_LIMIT_FIELDS,
  DEFAULT_LIMIT_FIELDS,
  draftChanged,
  limitBody,
  limitDraft,
  limitText,
  sourceWord,
} from './settings';

describe('limitDraft', () => {
  it('fills a box for each saved value and leaves the rest empty', () => {
    expect(limitDraft({ maxTurns: 60, taskCostUsd: 1.5 }, AGENT_LIMIT_FIELDS)).toEqual({
      maxTurns: '60',
      timeLimitMinutes: '',
      taskCostUsd: '1.5',
    });
  });
});

describe('limitBody', () => {
  it('sends a number for each filled box and null for each empty one', () => {
    expect(limitBody({ maxTurns: ' 60 ', cardCostUsd: '8' }, DEFAULT_LIMIT_FIELDS)).toEqual({
      body: { maxTurns: 60, timeLimitMinutes: null, taskCostUsd: null, cardCostUsd: 8 },
    });
  });

  it('refuses text that is no number', () => {
    expect(limitBody({ timeLimitMinutes: 'soon' }, AGENT_LIMIT_FIELDS)).toEqual({ error: 'Time must be a number' });
  });
});

describe('draftChanged', () => {
  it('says whether any box differs from what is saved', () => {
    expect(draftChanged({ maxTurns: '60' }, { maxTurns: 60 }, AGENT_LIMIT_FIELDS)).toBe(false);
    expect(draftChanged({ maxTurns: '61' }, { maxTurns: 60 }, AGENT_LIMIT_FIELDS)).toBe(true);
    expect(draftChanged({}, { taskCostUsd: 1 }, AGENT_LIMIT_FIELDS)).toBe(true);
  });
});

describe('sourceWord', () => {
  it('names where a limit comes from', () => {
    const sources: LimitSource[] = ['server', 'default', 'file', 'agent'];
    expect(sources.map(sourceWord)).toEqual(['server', 'default', 'agent.json', 'agent']);
  });
});

describe('limitText', () => {
  it('shows counts with their unit, dollars as money, and no value as no limit', () => {
    expect(limitText({ value: 80, source: 'server' }, { unit: 'turns' })).toBe('80 turns');
    expect(limitText({ value: 1.5, source: 'agent' }, { unit: 'USD' })).toBe('$1.50');
    expect(limitText({ source: 'server' }, { unit: 'USD' })).toBe('no limit');
  });
});
