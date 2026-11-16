import { describe, expect, it } from 'vitest';
import type { CardDetailView, SessionLineView, TaskView, TraceEntryView } from '@agent-board/events';
import {
  OVERVIEW,
  SESSION_FILTERS,
  filterSession,
  initialPane,
  initialTab,
  linesOf,
  originText,
  railNote,
  sessionCounts,
  taskRun,
  taskTabs,
} from './card-page';

const line = (id: string, kind: SessionLineView['kind'], text: string, extra: Partial<SessionLineView> = {}) =>
  ({ id, taskId: 't1', at: '2026-11-14T10:00:00Z', kind, text, ...extra }) satisfies SessionLineView;

const lines = [
  line('1', 'init', 'start'),
  line('2', 'assistant_text', 'Reading the store'),
  line('3', 'tool_call', 'Read store.ts'),
  line('4', 'tool_result', 'export class Store', { isError: false }),
  line('5', 'tool_result', 'Build failed', { isError: true }),
  line('6', 'permission_denied', 'git push'),
  line('7', 'other', 'thinking'),
  line('8', 'result', 'Done'),
];

describe('session filters', () => {
  it('lists the chips in order', () => {
    expect(SESSION_FILTERS.map((f) => f.key)).toEqual(['messages', 'tools', 'errors', 'all']);
  });

  it('counts what each filter shows', () => {
    expect(sessionCounts(lines)).toEqual({ messages: 2, tools: 4, errors: 2, all: 8 });
  });

  it('shows what the agent said, the tools, the errors, or everything', () => {
    const ids = (filter: Parameters<typeof filterSession>[1]) => filterSession(lines, filter, '').map((l) => l.id);
    expect(ids('messages')).toEqual(['2', '8']);
    expect(ids('tools')).toEqual(['3', '4', '5', '6']);
    expect(ids('errors')).toEqual(['5', '6']);
    expect(ids('all')).toHaveLength(8);
  });

  it('narrows to lines containing the search, ignoring case and spaces around it', () => {
    expect(filterSession(lines, 'all', '  STORE ').map((l) => l.id)).toEqual(['2', '3', '4']);
  });
});

const result = (taskId: string, turns?: number, durationMs?: number, costUsd?: number): TraceEntryView => ({
  at: 'T',
  type: 'session.result',
  text: 'Finished',
  taskId,
  ...(turns === undefined ? {} : { turns }),
  ...(durationMs === undefined ? {} : { durationMs }),
  ...(costUsd === undefined ? {} : { costUsd }),
});

describe('taskRun', () => {
  it('sums every run of the task and ignores other entries', () => {
    const trace = [
      result('t1', 4, 60_000, 0.1),
      result('t2', 9, 1, 9),
      { at: 'T', type: 'task.started', text: 'Started', taskId: 't1' },
      result('t1', 2, 30_000, 0.05),
      result('t1'),
    ];
    const run = taskRun(trace, 't1');
    expect(run).toMatchObject({ turns: 6, durationMs: 90_000 });
    expect(run.costUsd).toBeCloseTo(0.15);
  });
});

describe('railNote', () => {
  it('says a pending task is waiting', () => {
    expect(railNote({ status: 'pending' }, { turns: 0, durationMs: 0, costUsd: 0 })).toBe('waiting');
  });

  it('adds run time and cost once the task has run', () => {
    expect(railNote({ status: 'done' }, { turns: 4, durationMs: 125_000, costUsd: 0.64 })).toBe(
      'done · 2m 05s · $0.64',
    );
    expect(railNote({ status: 'done' }, { turns: 4, durationMs: 0, costUsd: 0.12 })).toBe('done · $0.12');
  });
});

const task = (id: string, status: TaskView['status']): TaskView => ({ id, agent: 'builder', title: 'B', status });

describe('initialPane', () => {
  it('opens on the running or paused task', () => {
    expect(initialPane({ column: 'running', tasks: [task('a', 'done'), task('b', 'running')] })).toBe('b');
    expect(initialPane({ column: 'running', tasks: [task('a', 'paused')] })).toBe('a');
  });

  it('opens on the failed task a card in review waits on', () => {
    expect(initialPane({ column: 'needs_review', tasks: [task('a', 'failed'), task('b', 'pending')] })).toBe('a');
  });

  it('opens on the overview, with its questions, while a task asks', () => {
    expect(initialPane({ column: 'needs_review', tasks: [task('a', 'failed'), task('b', 'asking')] })).toBe(OVERVIEW);
  });

  it('opens on the overview otherwise', () => {
    expect(initialPane({ column: 'needs_review', tasks: [task('a', 'done')] })).toBe(OVERVIEW);
    expect(initialPane({ column: 'done', tasks: [task('a', 'failed')] })).toBe(OVERVIEW);
  });
});

describe('task tabs', () => {
  it('offers Replay only for a task that ended and printed something', () => {
    const keys = (status: TaskView['status'], count: number) => taskTabs({ status }, count).map((t) => t.key);
    expect(keys('done', 3)).toEqual(['handoff', 'session', 'replay', 'details']);
    expect(keys('failed', 0)).toEqual(['handoff', 'session', 'details']);
    expect(keys('running', 3)).toEqual(['handoff', 'session', 'details']);
    expect(taskTabs({ status: 'done' }, 1)[2]?.label).toBe('Replay');
  });

  it('opens a live task on its session and a finished one on its handoff', () => {
    expect(initialTab({ status: 'running' })).toBe('session');
    expect(initialTab({ status: 'paused' })).toBe('session');
    expect(initialTab({ status: 'done' })).toBe('handoff');
  });
});

describe('originText', () => {
  it('names the issue, schedule or webhook that made the card', () => {
    expect(originText({ issue: { number: 42, url: 'u' } })).toBe('Issue #42');
    expect(originText({ schedule: 'nightly' })).toBe('Schedule nightly');
    expect(originText({ webhook: 'build-failed' })).toBe('Webhook build-failed');
    expect(originText({ prevention: { cardId: 'c1', cardTitle: 'Check the board', taskId: 't1', key: 'k' } })).toBe(
      'Prevention for Check the board',
    );
    expect(originText({})).toBeUndefined();
  });
});

describe('linesOf', () => {
  it('keeps one task’s lines', () => {
    const card = { sessionLines: [line('1', 'init', 'a'), { ...line('2', 'init', 'b'), taskId: 't2' }] };
    expect(linesOf(card as Pick<CardDetailView, 'sessionLines'>, 't2').map((l) => l.id)).toEqual(['2']);
  });
});
