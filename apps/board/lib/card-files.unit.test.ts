import { describe, expect, it } from 'vitest';
import type { CardDetailView } from '@agent-board/events';
import { REPORT_PATH, cardVersion, fileBody, formatSize, splitFiles } from './card-files';

describe('formatSize', () => {
  it('uses bytes, kilobytes or megabytes', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});

describe('splitFiles', () => {
  it('takes the report out of the list, when there is one', () => {
    const notes = { path: 'notes.txt', size: 1 };
    expect(REPORT_PATH).toBe('REPORT.md');
    expect(splitFiles([{ path: 'REPORT.md', size: 2 }, notes])).toEqual({
      report: { path: 'REPORT.md', size: 2 },
      others: [notes],
    });
    expect(splitFiles([notes])).toEqual({ others: [notes] });
  });
});

describe('fileBody', () => {
  it('gives the text, or says why the file is not shown', () => {
    expect(fileBody({ path: 'a', size: 1, text: 'x' })).toEqual({ text: 'x' });
    expect(fileBody({ path: 'a', size: 0 })).toEqual({ text: '' });
    expect(fileBody({ path: 'a', size: 3, unshown: 'binary' })).toEqual({ note: 'Not text: open it from the folder.' });
    expect(fileBody({ path: 'a', size: 3, unshown: 'too_large' })).toEqual({
      note: 'Larger than 1 MB: open it from the folder.',
    });
  });
});

describe('cardVersion', () => {
  it('changes with the column, each task’s status, and an edited title or goal', () => {
    const card: CardDetailView = {
      id: 'c',
      costUsd: 0,
      costLimitUsd: 5,
      attachments: [],
      title: 'T',
      column: 'running',
      work: 'general',
      chain: [
        { taskId: 'a', agent: 'planner', status: 'done' },
        { taskId: 'b', agent: 'builder', status: 'running' },
      ],
      goal: 'G',
      tasks: [],
      sessionLines: [],
    };
    const version = cardVersion(card);
    expect(cardVersion({ ...card })).toBe(version);
    expect(cardVersion({ ...card, column: 'needs_review' })).not.toBe(version);
    expect(cardVersion({ ...card, chain: [{ taskId: 'a', agent: 'planner', status: 'done' }] })).not.toBe(version);
    expect(cardVersion({ ...card, title: 'T2' })).not.toBe(version);
    expect(cardVersion({ ...card, goal: 'G2' })).not.toBe(version);
  });
});
