import type { CardDetailView, CardSummaryView, SessionLineView, TaskView } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';

export function toSummaryView(card: Card): CardSummaryView {
  return { id: card.id, title: card.title, column: card.column, agent: card.tasks[0]?.agent ?? '' };
}

export function toDetailView(card: Card, sessionLines: SessionLineView[]): CardDetailView {
  return {
    ...toSummaryView(card),
    goal: card.goal,
    repoPath: card.repoPath,
    ...(card.pullRequestUrl === undefined ? {} : { pullRequestUrl: card.pullRequestUrl }),
    tasks: card.tasks.map(toTaskView),
    sessionLines,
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
  };
}
