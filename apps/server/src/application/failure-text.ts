import type { ReviewRequestReason, TaskFailureReason } from '@agent-board/events';
import { usd } from '../domain/cost.js';

/** Why a task failed, in words: "turn limit (40)". */
export function describeFailure(reason: TaskFailureReason): string {
  if (isPlainFailure(reason)) return PLAIN_FAILURES[reason.kind];
  if (isCostFailure(reason)) {
    return `${COST_FAILURES[reason.kind]} (${usd(reason.costUsd)} of ${usd(reason.limitUsd)})`;
  }
  if ('message' in reason) return reason.message;
  switch (reason.kind) {
    case 'handoff_note_incomplete':
      return `the handoff note lacks ${reason.missing.join(', ')}`;
    case 'turn_limit':
      return `turn limit (${String(reason.limit)})`;
    case 'merge_unfinished':
      return `origin/${reason.base} is not merged and committed`;
  }
}

/** Failures whose words carry no details. */
const PLAIN_FAILURES = {
  time_limit: 'time limit',
  stopped_by_user: 'stopped by you',
  no_report: 'no report: REPORT.md is missing or empty',
} as const;

/** Failures over a cost limit: the card's, or one run of the task's. */
const COST_FAILURES = { cost_limit: 'card cost limit', task_cost_limit: 'task cost limit' } as const;

function isCostFailure(
  reason: TaskFailureReason,
): reason is Extract<TaskFailureReason, { kind: keyof typeof COST_FAILURES }> {
  return reason.kind in COST_FAILURES;
}

function isPlainFailure(
  reason: TaskFailureReason,
): reason is Extract<TaskFailureReason, { kind: keyof typeof PLAIN_FAILURES }> {
  return reason.kind in PLAIN_FAILURES;
}

const REVIEW_REASONS: Record<ReviewRequestReason['kind'], string> = {
  chain_finished: 'the chain finished',
  plan_edit: 'plan edits to approve',
  task_failed: 'a task failed',
  resume_failed: 'a task failed after its resume',
  checkpoint: 'a checkpoint: try the work, then pass it or stop here',
  questions: 'questions for you to answer',
  blocking_findings: 'blocking findings to send back',
  review_notes: 'a strict review’s notes for you to weigh',
};

/** Why a card stopped for review, in words: "a task failed". */
export function describeReviewReason(reason: ReviewRequestReason): string {
  return REVIEW_REASONS[reason.kind];
}
