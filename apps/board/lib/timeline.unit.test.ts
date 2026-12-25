import { describe, expect, it } from 'vitest';
import type { TraceEntryView } from '@agent-board/events';
import {
  cardTimeline,
  dividerTitle,
  nextLine,
  runStats,
  runsOf,
  sendBackHeading,
  withRunDividers,
  type Run,
} from './timeline';

const at = (minute: number): string => `2026-12-16T14:${String(minute).padStart(2, '0')}:00.000Z`;
const builder = { taskId: 'b', agent: 'builder' } as const;
const reviewer = { taskId: 'r', agent: 'reviewer' } as const;
const e = (minute: number, type: string, text: string, extra: Partial<TraceEntryView> = {}): TraceEntryView => ({
  at: at(minute),
  type,
  text,
  ...extra,
});
const result = (minute: number, who: typeof builder | typeof reviewer, costUsd: number): TraceEntryView =>
  e(minute, 'session.result', 'Session ended', { ...who, turns: 10, durationMs: 60_000, costUsd });

/** Builder, reviewer, Auto sends the findings back, builder again, reviewer waits. */
const TRACE: TraceEntryView[] = [
  e(1, 'card.created', 'Created with builder → reviewer'),
  e(2, 'task.started', 'Started on task/b', builder),
  e(2, 'task.service_created', 'Service mysql: task_b on 127.0.0.1:3306, made afresh for this run', builder),
  e(2, 'task.tool_servers_picked', 'Tool servers: none', builder),
  e(5, 'task.asked', 'Asked you: Pin dev-dependencies?', builder),
  e(6, 'card.questions_answered', 'You answered: 1. Pin dev-dependencies? Yes', builder),
  e(6, 'task.resumed', 'Went on with your answers', builder),
  e(10, 'task.finished', 'Finished: Built it', builder),
  result(10, builder, 1),
  e(10, 'task.started', 'Started on task/r', reviewer),
  e(20, 'task.finished', 'Finished: Two findings block', reviewer),
  result(20, reviewer, 0.5),
  e(20, 'card.review_requested', 'Stopped for review: blocking findings'),
  e(20, 'card.rejected', 'Auto: Rejected: The reviewer found problems', {
    comment: 'The reviewer found problems:\n\n1. A\n2. B',
    auto: true,
  }),
  e(20, 'task.reopened', 'Sent back into its own session', builder),
  e(20, 'task.requeued', 'Will run again after the rework', reviewer),
  result(30, builder, 2),
];

describe('cardTimeline', () => {
  const timeline = cardTimeline(TRACE, [
    { agent: 'builder', status: 'running' },
    { agent: 'reviewer', status: 'pending' },
    { agent: 'checker', status: 'pending' },
  ]);

  it('tells the card in time order: its own events, each run, and the send-back on the run it started', () => {
    expect(
      timeline.items.map((item) =>
        item.kind === 'run' ? `${item.run.agent} ${String(item.run.number)}` : item.entry.text,
      ),
    ).toEqual([
      'Created with builder → reviewer',
      'builder 1',
      'reviewer 1',
      'Stopped for review: blocking findings',
      'builder 2',
      'Will run again after the rework',
    ]);
    expect(timeline.next).toEqual(['reviewer', 'checker']);
  });

  it('cuts runs at starts and send-backs, sums their sessions’ results and keeps their questions', () => {
    const [first, second] = runsOf(timeline, 'b');
    expect(first).toMatchObject({
      key: 'b-1',
      how: 'Started on task/b',
      state: 'finished',
      startedAt: at(2),
      endedAt: at(10),
      ending: 'Finished: Built it',
      turns: 10,
      durationMs: 60_000,
      costUsd: 1,
    });
    expect(first?.notes.map((n) => n.type)).toEqual(['task.asked', 'card.questions_answered']);
    expect(first).not.toHaveProperty('sentBack');
    expect(second).toMatchObject({ key: 'b-2', state: 'running', how: 'Sent back into its own session', costUsd: 2 });
    expect(second?.sentBack).toEqual({
      at: at(20),
      by: 'Auto',
      after: 'reviewer',
      comment: 'The reviewer found problems:\n\n1. A\n2. B',
    });
  });

  it('ends a run that failed or was stopped, and leaves a reopen with no send-back bare', () => {
    const trace = [
      e(1, 'task.started', 'Started', builder),
      e(2, 'task.failed', 'Failed: no report', builder),
      e(3, 'task.reopened', 'Sent back into its own session', builder),
      e(4, 'task.killed', 'Stopped by you', builder),
    ];
    const runs = runsOf(cardTimeline(trace, []), 'b');
    expect(runs.map((r) => [r.state, r.ending])).toEqual([
      ['failed', 'Failed: no report'],
      ['failed', 'Stopped by you'],
    ]);
    expect(runs[1]).not.toHaveProperty('sentBack');
  });

  it('takes a send-back by you, with its files, before any run ended', () => {
    const attachments = [{ number: 1, name: 'a.png', mediaType: 'image/png', size: 3 }];
    const trace = [
      e(1, 'card.rejected', 'Rejected: Redo', { attachments }),
      e(1, 'task.reopened', 'Sent back into its own session', builder),
    ];
    expect(runsOf(cardTimeline(trace, []), 'b')[0]?.sentBack).toEqual({
      at: at(1),
      by: 'you',
      comment: 'Rejected: Redo',
      attachments,
    });
  });

  it('counts a result that reported nothing as nothing, for a task whose agent the trace does not know', () => {
    const trace = [
      e(1, 'task.started', 'Started', { taskId: 'x' }),
      e(2, 'session.result', 'Session ended', { taskId: 'x' }),
    ];
    expect(runsOf(cardTimeline(trace, []), 'x')[0]).toMatchObject({ agent: '', turns: 0, durationMs: 0, costUsd: 0 });
  });

  it('shows a failed drop of a task’s database, and leaves one that worked to the full trace', () => {
    const trace = [
      e(1, 'task.started', 'Started', builder),
      e(2, 'task.finished', 'Finished: Built it', builder),
      e(3, 'task.service_dropped', 'Service redis: dropped task_b', builder),
      e(3, 'task.service_drop_failed', 'Service mysql: could not drop task_b', builder),
    ];
    const notes = cardTimeline(trace, []).items.flatMap((i) => (i.kind === 'note' ? [i.entry.text] : []));
    expect(notes).toEqual(['Service mysql: could not drop task_b']);
  });

  it('drops a result before any run, and keeps a quiet task event out of the story', () => {
    const trace = [result(1, builder, 1), e(2, 'task.held', 'Waits for a slot', builder)];
    expect(cardTimeline(trace, []).items).toEqual([]);
  });
});

describe('run words', () => {
  it('says what a run cost, or nothing before its session reported', () => {
    expect(runStats({ turns: 12, durationMs: 185_000, costUsd: 1.2 })).toBe('12 turns · 3m 05s · $1.20');
    expect(runStats({ turns: 0, durationMs: 0, costUsd: 0 })).toBe('');
  });

  it('names who sent the work back, and after whom when that was someone else', () => {
    const sendBack = { at: at(1), by: 'Auto', after: 'reviewer', comment: 'x' } as const;
    expect(sendBackHeading(sendBack, 'builder')).toBe('↩ Auto sent it back to the builder, after the reviewer');
    expect(sendBackHeading({ ...sendBack, by: 'you', after: 'builder' }, 'builder')).toBe(
      '↩ you sent it back to the builder',
    );
    expect(sendBackHeading({ at: at(1), by: 'you', comment: 'x' }, 'builder')).toBe(
      '↩ you sent it back to the builder',
    );
  });

  it('lists who runs next', () => {
    expect(nextLine(['reviewer', 'checker'])).toBe('reviewer, then checker');
  });

  it('heads a divider with the run, marking a send-back', () => {
    const sentBack = { at: at(20), by: 'you', comment: 'x' } as const;
    expect(dividerTitle({ number: 2, startedAt: at(20), sentBack }, 'en-GB')).toMatch(/^↩ Run 2 · \d\d:\d\d:00$/);
    expect(dividerTitle({ number: 1, startedAt: at(2) }, 'en-GB')).toMatch(/^Run 1 · \d\d:\d\d:00$/);
  });
});

describe('withRunDividers', () => {
  const run = (number: number, minute: number): Run => ({
    key: `b-${String(number)}`,
    taskId: 'b',
    agent: 'builder',
    number,
    startedAt: at(minute),
    how: 'Started',
    state: 'finished',
    notes: [],
    turns: 0,
    durationMs: 0,
    costUsd: 0,
  });
  const turn = (minute: number) => ({ id: String(minute), start: Date.parse(at(minute)) });

  it('shows no dividers for a task that ran once', () => {
    expect(withRunDividers([turn(3)], [run(1, 2)])).toEqual([{ kind: 'turn', turn: turn(3) }]);
  });

  it('puts each run’s divider under its turns, newest first, and none for a run with no turns shown', () => {
    const runs = [run(1, 2), run(2, 10), run(3, 20)];
    const items = withRunDividers([turn(25), turn(4), turn(1)], runs);
    expect(items.map((i) => (i.kind === 'turn' ? i.turn.id : `run ${String(i.run.number)}`))).toEqual([
      '25',
      'run 3',
      '4',
      '1',
      'run 1',
    ]);
  });
});
