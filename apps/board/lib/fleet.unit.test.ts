import { describe, expect, it } from 'vitest';
import type { FleetTaskView } from '@agent-board/events';
import { duration, fleetActions, fleetRow, flagLabel } from './fleet';

const task: FleetTaskView = {
  cardId: 'c',
  cardTitle: 'Add route',
  taskId: 't',
  agent: 'builder',
  status: 'running',
  runMs: 245_000,
  turns: 12,
  cardCostUsd: 0.5,
  quietMs: 8_000,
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

describe('fleetRow', () => {
  it('describes a running task', () => {
    expect(fleetRow(task)).toEqual({
      status: 'Running',
      runTime: '4m 05s',
      turns: '12',
      cost: '$0.50',
      lastEvent: '8s ago',
    });
  });

  it('says why a task looks stuck', () => {
    expect(fleetRow({ ...task, stuck: 'quiet' }).stuck).toBe('Looks stuck: no events for a while');
    expect(fleetRow({ ...task, stuck: 'looping' }).stuck).toBe('Looks stuck: the same tool call again and again');
  });

  it('describes a paused task, and one waiting to resume', () => {
    expect(fleetRow({ ...task, status: 'paused' })).toMatchObject({ status: 'Paused', lastEvent: '–' });
    expect(fleetRow({ ...task, status: 'paused', resumeRequested: true }).status).toBe(
      'Paused, resumes when a slot is free',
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
