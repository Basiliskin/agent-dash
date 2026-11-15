import { describe, expect, it } from 'vitest';
import type { AgentView, LessonView } from '@agent-board/events';
import {
  AGENT_TABS,
  LESSONS,
  LESSON_STATE,
  agentLessons,
  diffCounts,
  focusedDiff,
  inboxLessons,
  initialPane,
  initialTab,
  recordLine,
  recordShares,
  runStatus,
  waitingCount,
} from './agents-page';
import { waitsForUser } from './lessons';

const role = (...lines: string[]) => `${lines.join('\n')}\n`;

describe('focusedDiff', () => {
  it('keeps the changed lines with two around them and folds the rest', () => {
    const before = role('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');
    const after = role('a', 'b', 'c', 'd', 'E', 'f', 'g', 'h', 'i');
    expect(focusedDiff(before, after)).toEqual([
      { kind: 'gap', count: 2 },
      { kind: 'same', text: 'c' },
      { kind: 'same', text: 'd' },
      { kind: 'removed', text: 'e' },
      { kind: 'added', text: 'E' },
      { kind: 'same', text: 'f' },
      { kind: 'same', text: 'g' },
      { kind: 'gap', count: 2 },
    ]);
  });

  it('folds a file with no change into one gap, and counts what a diff adds and removes', () => {
    expect(focusedDiff(role('a', 'b'), role('a', 'b'))).toEqual([{ kind: 'gap', count: 2 }]);
    expect(diffCounts(focusedDiff(role('a'), role('b', 'c')))).toEqual({ added: 2, removed: 1 });
  });
});

const lesson = (id: string, agent: string, status: LessonView['status']): LessonView => ({
  id,
  agent,
  cardId: 'c',
  cardTitle: 'Card',
  comment: 'x',
  status,
  requestedAt: 'T',
});

const lessons = [
  lesson('1', 'builder', 'accepted'),
  lesson('2', 'builder', 'drafting'),
  lesson('3', 'builder', 'proposed'),
  lesson('4', 'reviewer', 'no_change'),
  lesson('5', 'builder', 'discarded'),
  lesson('6', 'planner', 'draft_failed'),
];

describe('lessons', () => {
  it('labels every lesson state', () => {
    expect(LESSON_STATE.proposed).toEqual({ label: 'Change proposed', tone: 'plan' });
  });

  it('waits for the user on proposals, no-change answers and failed drafts', () => {
    expect(lessons.filter(waitsForUser).map((l) => l.id)).toEqual(['3', '4', '6']);
  });

  it('shows waiting lessons first in the inbox, then those being drafted', () => {
    expect(inboxLessons(lessons).map((l) => l.id)).toEqual(['3', '4', '6', '2']);
  });

  it('counts one agent’s waiting lessons and lists its open ones before its decided ones, newest first', () => {
    expect(waitingCount(lessons, 'builder')).toBe(1);
    expect(agentLessons(lessons, 'builder').map((l) => l.id)).toEqual(['2', '3', '5', '1']);
  });
});

const agent = (name: string): AgentView => ({
  name,
  summary: '',
  role: '',
  record: { tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 },
  runs: [],
  tools: [],
  web: false,
  servers: [],
  maxTurns: 1,
  timeLimitMinutes: 1,
});

describe('initialPane and initialTab', () => {
  it('opens on the lessons when one waits, else on the first agent', () => {
    expect(initialPane([agent('builder')], lessons)).toBe(LESSONS);
    expect(initialPane([agent('builder')], [lesson('1', 'builder', 'drafting')])).toBe('builder');
    expect(initialPane([], [])).toBe(LESSONS);
  });

  it('opens an agent on its lessons when one waits for the user, else on its runs', () => {
    expect(initialTab(lessons, 'reviewer')).toBe('lessons');
    expect(initialTab(lessons, 'investigator')).toBe('runs');
    expect(AGENT_TABS.map((t) => t.key)).toEqual(['lessons', 'role', 'runs', 'settings']);
  });
});

describe('the record', () => {
  it('says it in one line, leaving out what is zero', () => {
    expect(recordLine({ tasks: 22, done: 17, failed: 3, sentBack: 5, costUsd: 14.08 })).toBe(
      '22 tasks · 77% done · 3 failed · 5 sent back · $14.08',
    );
    expect(recordLine({ tasks: 1, done: 1, failed: 0, sentBack: 0, costUsd: 0 })).toBe('1 task · 100% done');
    expect(recordLine({ tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 })).toBe('No tasks yet');
  });

  it('splits the bar into done, failed and still open', () => {
    expect(recordShares({ tasks: 4, done: 2, failed: 1, sentBack: 9, costUsd: 0 })).toEqual({
      done: 50,
      failed: 25,
      open: 25,
    });
    expect(recordShares({ tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 })).toEqual({
      done: 0,
      failed: 0,
      open: 0,
    });
  });

  it('names a pending run as waiting to rerun', () => {
    expect(runStatus('pending')).toBe('waiting to rerun');
    expect(runStatus('done')).toBe('done');
  });
});
