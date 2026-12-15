import { describe, expect, it } from 'vitest';
import type { CapacityView, FleetTaskView } from '@agent-board/events';
import {
  byUrgency,
  duration,
  fleetActions,
  flagLabel,
  fleetForProject,
  initialTask,
  meters,
  otherRunningLine,
  queueNote,
  statusText,
  troubles,
  usageLine,
} from './fleet';

const task: FleetTaskView = {
  cardId: 'c',
  cardTitle: 'Add route',
  taskId: 't',
  agent: 'builder',
  status: 'running',
  runMs: 245_000,
  turns: 12,
  cardCostUsd: 0.5,
  cardCostLimitUsd: 5,
  quietMs: 8_000,
  taskTitle: 'Build',
  step: 1,
  steps: 2,
  timeLimitMinutes: 20,
  maxTurns: 40,
};

describe('duration', () => {
  it('shows seconds, minutes or hours', () => {
    expect([duration(-5), duration(45_900), duration(245_000), duration(3_725_000)]).toEqual([
      '0s',
      '45s',
      '4m 05s',
      '1h 02m',
    ]);
  });
});

describe('troubles', () => {
  it('finds nothing wrong with a task well inside its limits', () => {
    expect(troubles(task)).toEqual([]);
  });

  it('says why a task looks stuck, and which limits are close', () => {
    const near = { ...task, stuck: 'looping' as const, runMs: 17 * 60_000, turns: 36, cardCostUsd: 4.31 };
    expect(troubles(near)).toEqual([
      { kind: 'looping', text: 'Same tool call again and again', tone: 'bad' },
      { kind: 'time', text: '3m 00s left of its time', tone: 'warn' },
      { kind: 'turns', text: '4 turns left', tone: 'warn' },
      { kind: 'cost', text: 'Card at $4.31 of $5.00', tone: 'warn' },
    ]);
    expect(troubles({ ...task, stuck: 'quiet', quietMs: 420_000 })[0]?.text).toBe('Quiet for 7m 00s');
  });

  it('skips the time and turn checks when the agent’s limits are unknown', () => {
    const unknown: FleetTaskView = { ...task };
    delete unknown.timeLimitMinutes;
    delete unknown.maxTurns;
    expect(troubles({ ...unknown, runMs: 1e9, turns: 1e6 })).toEqual([]);
  });
});

describe('order and opening task', () => {
  it('puts tasks that need a look first, then running, then paused', () => {
    const paused = { ...task, taskId: 'p', status: 'paused' as const };
    const stuck = { ...task, taskId: 's', stuck: 'quiet' as const };
    expect(byUrgency([paused, task, stuck]).map((t) => t.taskId)).toEqual(['s', 't', 'p']);
    expect(initialTask([paused, task])).toBe('t');
    expect(initialTask([])).toBeUndefined();
  });
});

describe('statusText', () => {
  it('says running, paused, or paused and waiting for a slot', () => {
    expect(statusText(task)).toBe('Running');
    expect(statusText({ status: 'paused' })).toBe('Paused');
    expect(statusText({ status: 'paused', resumeRequested: true })).toBe('Paused · resumes when a slot frees');
  });
});

describe('meters', () => {
  it('measures time, turns and card cost against their limits', () => {
    expect(meters({ ...task, runMs: 20 * 60_000, turns: 32 })).toEqual([
      { label: 'Time', percent: 100, text: '20m 00s / 20m', tone: 'bad' },
      { label: 'Turns', percent: 80, text: '32 / 40', tone: 'warn' },
      { label: 'Card cost', percent: 10, text: '$0.50 / $5.00', tone: 'ok' },
    ]);
  });

  it('shows only the card cost when the agent’s limits are unknown', () => {
    const unknown: FleetTaskView = { ...task };
    delete unknown.timeLimitMinutes;
    delete unknown.maxTurns;
    expect(meters(unknown).map((m) => m.label)).toEqual(['Card cost']);
  });
});

describe('usageLine and queueNote', () => {
  const now = new Date('2026-11-14T10:00:00.000Z');
  const capacity: CapacityView = { running: 1, limit: 3, usageHold: 0.8, heldForUsage: false };

  it('says the plan usage, whether it holds new starts, and when it resets', () => {
    expect(usageLine(capacity, now)).toEqual({ text: 'Plan usage not reported yet', held: false });
    expect(usageLine({ ...capacity, fiveHourUtilization: 0.31 }, now).text).toBe('Plan usage 31%');
    const held = {
      ...capacity,
      fiveHourUtilization: 0.84,
      heldForUsage: true,
      fiveHourResetsAt: '2026-11-14T11:12:00.000Z',
    };
    expect(usageLine(held, now)).toEqual({ text: 'Plan usage 84% · new starts wait · resets in 1h 12m', held: true });
  });

  it('says who a queued card starts with, how long it waited, and what for', () => {
    const queued = { cardId: 'c', cardTitle: 'C', agent: 'investigator', readyAt: '2026-11-14T09:51:00.000Z' };
    expect(queueNote({ ...queued, waitsFor: 'usage' }, now)).toBe(
      'investigator · waiting 9m 00s · held for plan usage',
    );
    expect(queueNote({ ...queued, waitsFor: 'slot' }, now)).toBe('investigator · waiting 9m 00s · waits for a slot');
    expect(queueNote({ ...queued, waitsFor: 'project' }, now)).toBe(
      'investigator · waiting 9m 00s · waits for its project’s running card',
    );
  });
});

describe('fleetActions', () => {
  it('offers pause while running, and resume while paused unless already asked', () => {
    expect(fleetActions(task)).toEqual({ canPause: true, canResume: false });
    expect(fleetActions({ ...task, status: 'paused' })).toEqual({ canPause: false, canResume: true });
    expect(fleetActions({ ...task, status: 'paused', resumeRequested: true })).toEqual({
      canPause: false,
      canResume: false,
    });
  });
});

describe('flagLabel', () => {
  it('names the tile’s badge', () => {
    expect([flagLabel('paused'), flagLabel('looks_stuck'), flagLabel(undefined)]).toEqual([
      'Paused',
      'Looks stuck',
      undefined,
    ]);
  });
});

describe('fleetForProject', () => {
  const queued = {
    cardId: 'q',
    cardTitle: 'Q',
    agent: 'builder',
    readyAt: '2026-11-14T09:51:00.000Z',
    waitsFor: 'slot' as const,
  };
  const fleet = {
    tasks: [
      task,
      { ...task, cardId: 'd', taskId: 'u' },
      { ...task, cardId: 'e', taskId: 'v', status: 'paused' as const },
    ],
    queue: [queued, { ...queued, cardId: 'r' }],
  };
  const cards = [
    { id: 'c', projectId: 'shop' },
    { id: 'q', projectId: 'shop' },
    { id: 'd', projectId: 'docs' },
    { id: 'e', projectId: 'docs' },
    { id: 'r' },
  ];

  it('keeps everything for all projects', () => {
    expect(fleetForProject(fleet, cards, '')).toEqual({ ...fleet, otherRunning: 0 });
  });

  it('keeps one project’s tasks and queue, counting the running tasks of the others', () => {
    const kept = fleetForProject(fleet, cards, 'shop');
    expect(kept.tasks.map((t) => t.taskId)).toEqual(['t']);
    expect(kept.queue.map((q) => q.cardId)).toEqual(['q']);
    expect(kept.otherRunning).toBe(1);
    expect(otherRunningLine(kept.otherRunning)).toBe('1 running in other project');
    expect(otherRunningLine(2)).toBe('2 running in other projects');
    expect(otherRunningLine(0)).toBeUndefined();
  });
});
