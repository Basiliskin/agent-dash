import type { CardDetailView, CardSummaryView, ProposalView, SessionLineView, TaskView } from '@agent-board/events';
import type { Card, Proposal, Task } from '../domain/card.js';
import { describePlanEdit } from '../domain/plan.js';

export function toSummaryView(card: Card): CardSummaryView {
  return {
    id: card.id,
    title: card.title,
    column: card.column,
    work: card.work.kind,
    chain: card.tasks.map((t) => ({
      taskId: t.id,
      agent: t.agent,
      status: t.status,
      ...(t.failure === undefined ? {} : { failure: t.failure.kind }),
    })),
  };
}

/** `folder` is the card's own folder, for general work. */
export function toDetailView(
  card: Card,
  sessionLines: SessionLineView[],
  extra: { rejectsTo?: string; folder?: string } = {},
): CardDetailView {
  const { rejectsTo, folder } = extra;
  return {
    ...toSummaryView(card),
    goal: card.goal,
    ...(card.work.kind === 'repo' ? { repoPath: card.work.repoPath } : {}),
    ...(folder === undefined ? {} : { folder }),
    ...(card.schedule ? { schedule: card.schedule.name } : {}),
    ...(card.issue ? { issue: { number: card.issue.number, url: card.issue.url } } : {}),
    ...(card.webhook ? { webhook: card.webhook.name } : {}),
    ...(card.pullRequestUrl === undefined ? {} : { pullRequestUrl: card.pullRequestUrl }),
    tasks: card.tasks.map(toTaskView),
    ...(card.proposal ? { proposal: toProposalView(card, card.proposal) } : {}),
    sessionLines,
    ...(rejectsTo === undefined ? {} : { rejectsTo }),
  };
}

function toTaskView(task: Task): TaskView {
  return {
    id: task.id,
    agent: task.agent,
    title: task.title,
    status: task.status,
    ...(task.branch === undefined ? {} : { branch: task.branch }),
    ...(task.handoffNote === undefined ? {} : { handoffNote: task.handoffNote }),
    ...(task.failure === undefined ? {} : { failure: task.failure }),
    ...(task.resumeRequestedAt === undefined ? {} : { resumeRequested: true }),
  };
}

function toProposalView(card: Card, proposal: Proposal): ProposalView {
  return {
    taskId: proposal.taskId,
    agent: proposal.agent,
    edits: proposal.edits.map(({ edit, reason }) => ({ description: describePlanEdit(card, edit), reason })),
  };
}
