import { describe, expect, it } from 'vitest';
import type { CardDetailView, SessionLineView, TaskStatus } from '@agent-board/events';
import { SPEEDS, advance, replayTimeline, replayableTasks, shownCount } from './replay';

const line = (id: string, at: string, taskId = 'a'): SessionLineView => ({
  id,
  taskId,
  at: `2026-11-13T10:00:${at}.000Z`,
  kind: 'assistant_text',
  text: id,
});

describe('replayableTasks', () => {
  it('offers finished or failed tasks whose sessions printed something', () => {
    const task = (id: string, status: TaskStatus) => ({ id, agent: 'builder', title: 'T', status });
    const card: CardDetailView = {
      id: 'c',
      title: 'T',
      work: 'repo',
      column: 'needs_review',
      chain: [],
      goal: 'G',
      repoPath: '/r',
      tasks: [task('a', 'done'), task('b', 'failed'), task('c', 'running'), task('d', 'done')],
      sessionLines: [line('1', '00', 'a'), line('2', '01', 'b'), line('3', '02', 'c')],
    };
    expect(replayableTasks(card).map((t) => t.id)).toEqual(['a', 'b']);
  });
});

describe('replayTimeline', () => {
  it('keeps short gaps, shortens long ones, and ignores lines out of order', () => {
    expect(replayTimeline([line('1', '00'), line('2', '01'), line('3', '40'), line('4', '39')])).toEqual([
      0, 1000, 4000, 4000,
    ]);
    expect(replayTimeline([])).toEqual([]);
  });
});

describe('shownCount and advance', () => {
  it('shows the lines whose time has come, and stops at the end', () => {
    const timeline = [0, 1000, 4000];
    expect([shownCount(timeline, 0), shownCount(timeline, 999), shownCount(timeline, 5000)]).toEqual([1, 1, 3]);
    expect(advance(1000, 100, SPEEDS[2], 4000)).toBe(1500);
    expect(advance(3900, 100, 10, 4000)).toBe(4000);
  });
});
