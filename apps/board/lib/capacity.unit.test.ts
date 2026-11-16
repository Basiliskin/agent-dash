import { describe, expect, it } from 'vitest';
import { agentLimits, capacityLine } from './capacity';

describe('capacityLine', () => {
  it('says how many cards run out of how many may', () => {
    expect(capacityLine({ running: 1, limit: 3, usageHold: 0.8, heldForUsage: false })).toBe('Running 1 of 3');
  });

  it('adds plan usage when it is known, and says when new starts wait for it', () => {
    expect(capacityLine({ running: 2, limit: 3, fiveHourUtilization: 0.834, usageHold: 0.8, heldForUsage: true })).toBe(
      'Running 2 of 3 · plan usage 83% · new starts wait until plan usage resets',
    );
  });
});

describe('agentLimits', () => {
  const agent = { name: 'builder', summary: 's', tools: [], web: false, maxTurns: 80, timeLimitMinutes: 45 };

  it('lists turns and minutes', () => {
    expect(agentLimits(agent)).toBe('80 turns · 45 min');
  });

  it('adds web access and the model when the agent has them', () => {
    expect(agentLimits({ ...agent, web: true, model: 'opus' })).toBe('80 turns · 45 min · web · opus');
  });

  it('adds the task cost limit when the agent has one', () => {
    expect(agentLimits({ ...agent, taskCostUsd: 1.5 })).toBe('80 turns · 45 min · $1.50 a run');
  });
});
