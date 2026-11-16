import { describe, expect, it } from 'vitest';
import type { EventContext } from './card.js';
import {
  NOTHING_SAVED,
  agentInForce,
  defaultsInForce,
  limitsView,
  saveAgentLimits,
  saveDefaultLimits,
  type SavedLimits,
} from './limits.js';

const SERVER = { maxTurns: 80, timeLimitMinutes: 45, cardCostUsd: 5 };
const ctx: EventContext = { at: '2026-11-16T10:00:00.000Z', nextId: () => 'e1' };

describe('defaultsInForce', () => {
  it('follows the server where the user set nothing, with no task cost limit', () => {
    expect(defaultsInForce(SERVER, NOTHING_SAVED)).toEqual({
      maxTurns: { value: 80, source: 'server' },
      timeLimitMinutes: { value: 45, source: 'server' },
      taskCostUsd: { source: 'server' },
      cardCostUsd: { value: 5, source: 'server' },
    });
  });

  it('takes what the user set', () => {
    const saved = { defaults: { maxTurns: 50, timeLimitMinutes: 20, taskCostUsd: 1.5, cardCostUsd: 8 }, agents: {} };
    expect(defaultsInForce(SERVER, saved)).toEqual({
      maxTurns: { value: 50, source: 'default' },
      timeLimitMinutes: { value: 20, source: 'default' },
      taskCostUsd: { value: 1.5, source: 'default' },
      cardCostUsd: { value: 8, source: 'default' },
    });
  });
});

describe('agentInForce', () => {
  const saved: SavedLimits = { defaults: { taskCostUsd: 2 }, agents: { builder: { maxTurns: 99, taskCostUsd: 3 } } };

  it('takes the agent’s own setting first, then its file, then the defaults', () => {
    expect(agentInForce(SERVER, saved, 'builder', { maxTurns: 10, timeLimitMinutes: 15 })).toEqual({
      maxTurns: { value: 99, source: 'agent' },
      timeLimitMinutes: { value: 15, source: 'file' },
      taskCostUsd: { value: 3, source: 'agent' },
    });
    expect(agentInForce(SERVER, saved, 'reviewer', {})).toEqual({
      maxTurns: { value: 80, source: 'server' },
      timeLimitMinutes: { value: 45, source: 'server' },
      taskCostUsd: { value: 2, source: 'default' },
    });
  });
});

describe('limitsView', () => {
  it('shows the defaults and each agent with what the user set and what is in force', () => {
    const saved: SavedLimits = { defaults: { cardCostUsd: 7 }, agents: { builder: { timeLimitMinutes: 60 } } };
    const view = limitsView(SERVER, saved, [
      { name: 'builder', limits: {} },
      { name: 'reviewer', limits: { maxTurns: 30 } },
    ]);
    expect(view.defaults).toMatchObject({ set: { cardCostUsd: 7 }, inForce: { cardCostUsd: { value: 7 } } });
    expect(view.agents).toEqual([
      {
        name: 'builder',
        set: { timeLimitMinutes: 60 },
        inForce: {
          maxTurns: { value: 80, source: 'server' },
          timeLimitMinutes: { value: 60, source: 'agent' },
          taskCostUsd: { source: 'server' },
        },
      },
      {
        name: 'reviewer',
        set: {},
        inForce: {
          maxTurns: { value: 30, source: 'file' },
          timeLimitMinutes: { value: 45, source: 'server' },
          taskCostUsd: { source: 'server' },
        },
      },
    ]);
  });
});

describe('saveDefaultLimits', () => {
  it('replaces the defaults with the values given, leaving out unset ones, and records before and after', () => {
    const saved = { defaults: { maxTurns: 50 }, agents: {} };
    const change = saveDefaultLimits(saved, { cardCostUsd: 9 }, ctx);
    expect(change).toEqual({
      values: { cardCostUsd: 9 },
      event: {
        id: 'e1',
        type: 'limits.saved',
        at: ctx.at,
        actor: { kind: 'user' },
        from: { maxTurns: 50 },
        to: { cardCostUsd: 9 },
      },
    });
  });

  it('refuses a limit that is not a positive number, turns that are not whole, and unknown keys', () => {
    expect(() => saveDefaultLimits(NOTHING_SAVED, { cardCostUsd: 0 }, ctx)).toThrow(
      'Card budget must be a positive number',
    );
    expect(() => saveDefaultLimits(NOTHING_SAVED, { timeLimitMinutes: Infinity }, ctx)).toThrow('Minutes must be');
    expect(() => saveDefaultLimits(NOTHING_SAVED, { taskCostUsd: -1 }, ctx)).toThrow('Task cost must be');
    expect(() => saveDefaultLimits(NOTHING_SAVED, { maxTurns: '5' as unknown as number }, ctx)).toThrow(
      'Turns must be a positive number',
    );
    expect(() => saveDefaultLimits(NOTHING_SAVED, { maxTurns: 2.5 }, ctx)).toThrow('Turns must be a whole number');
    expect(() => saveDefaultLimits(NOTHING_SAVED, { model: 1 } as never, ctx)).toThrow(
      'model is not a limit that can be set here',
    );
  });
});

describe('saveAgentLimits', () => {
  it('sets one agent’s limits and names the agent in the event', () => {
    const change = saveAgentLimits(NOTHING_SAVED, 'builder', { maxTurns: 100 }, ctx);
    expect(change).toMatchObject({ agent: 'builder', values: { maxTurns: 100 } });
    expect(change.event).toMatchObject({ agent: 'builder', from: {}, to: { maxTurns: 100 } });
    const again = saveAgentLimits({ defaults: {}, agents: { builder: { maxTurns: 100 } } }, 'builder', {}, ctx);
    expect(again.event).toMatchObject({ from: { maxTurns: 100 }, to: {} });
  });

  it('refuses a card budget for one agent: the budget belongs to the card', () => {
    expect(() => saveAgentLimits(NOTHING_SAVED, 'builder', { cardCostUsd: 3 } as never, ctx)).toThrow(
      'cardCostUsd is not a limit that can be set here',
    );
  });
});
