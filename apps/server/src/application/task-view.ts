import type { TaskView } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';
import { prototypeOf } from '../domain/prototype.js';

/** One task as the card's detail shows it, with the HTML prototype it built when the board can open one. */
export function toTaskView(card: Card, task: Task, canChangeFiles: (agent: string) => boolean): TaskView {
  return {
    id: task.id,
    agent: task.agent,
    title: task.title,
    status: task.status,
    ...(task.branch === undefined ? {} : { branch: task.branch }),
    ...(task.handoffNote === undefined ? {} : { handoffNote: task.handoffNote }),
    ...prototypeField(card, task, canChangeFiles(task.agent)),
    ...(task.failure === undefined ? {} : { failure: task.failure }),
    ...(task.resumeRequestedAt === undefined ? {} : { resumeRequested: true }),
    ...(task.questions === undefined ? {} : { questions: [...task.questions] }),
    ...(task.checkpoint === undefined ? {} : { checkpoint: task.checkpoint }),
    ...(task.checkpointPassed === undefined ? {} : { checkpointPassed: task.checkpointPassed }),
    ...(task.toolServers?.skipped.length ? { skippedToolServers: [...task.toolServers.skipped] } : {}),
  };
}

function prototypeField(card: Card, task: Task, changesFiles: boolean): Pick<TaskView, 'prototype'> {
  const prototype = prototypeOf(card, task, changesFiles);
  return prototype === undefined ? {} : { prototype };
}
