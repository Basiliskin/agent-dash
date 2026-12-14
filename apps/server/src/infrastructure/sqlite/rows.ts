import type { SQLOutputValue } from 'node:sqlite';
import type {
  FailureAnalysisResult,
  FailureAnalysisStatus,
  HandoffNote,
  LessonDraft,
  LessonStatus,
  TaskFailureReason,
} from '@agent-board/events';
import type { FailureAnalysis, Lesson, Task } from '../../domain/card.js';
import { reviewMarks } from '../../domain/review-steps.js';

/** One row as SQLite returns it. */
export type Row = Record<string, SQLOutputValue>;

export function toLesson(row: Row): Lesson {
  return {
    id: String(row['id']),
    cardId: String(row['card_id']),
    taskId: String(row['task_id']),
    agent: String(row['agent']),
    comment: String(row['comment']),
    status: String(row['status']) as LessonStatus,
    requestedAt: String(row['requested_at']),
    ...optionalJson<HandoffNote>('handoffNote', row['handoff_note']),
    ...optionalJson<LessonDraft>('draft', row['draft']),
  };
}

export function toAnalysis(row: Row): FailureAnalysis {
  return {
    id: String(row['id']),
    cardId: String(row['card_id']),
    taskId: String(row['task_id']),
    agent: String(row['agent']),
    failure: JSON.parse(String(row['failure'])) as TaskFailureReason,
    status: String(row['status']) as FailureAnalysisStatus,
    requestedAt: String(row['requested_at']),
    ...optionalJson<FailureAnalysisResult>('result', row['result']),
  };
}

export function optional<K extends string>(key: K, value: SQLOutputValue | undefined): Partial<Record<K, string>> {
  return value === null || value === undefined ? {} : ({ [key]: String(value) } as Record<K, string>);
}

/** A task's review marks, or null for a task that has none. */
export function reviewJson(task: Task): string | null {
  const marks = reviewMarks(task);
  return Object.keys(marks).length === 0 ? null : JSON.stringify(marks);
}

export function jsonOrNull(value: object | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

export function optionalJson<T>(key: string, value: SQLOutputValue | undefined): Record<string, T> {
  return value === null || value === undefined ? {} : { [key]: JSON.parse(String(value)) as T };
}

/** A task's review marks from their column. */
export function reviewOf(value: SQLOutputValue | undefined): Pick<Task, 'projectStep' | 'strictness'> {
  return typeof value === 'string' ? reviewMarks(JSON.parse(value) as Pick<Task, 'projectStep' | 'strictness'>) : {};
}
