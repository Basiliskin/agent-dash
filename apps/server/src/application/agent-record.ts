import type { AgentRecordView, AgentRunView, BoardEvent, SessionLineView } from '@agent-board/events';
import type { Card } from '../domain/card.js';

/** One card with its events and its sessions' results: what an agent's record is read from. */
export interface CardHistory {
  readonly card: Card;
  readonly events: readonly BoardEvent[];
  readonly results: readonly SessionLineView[];
}

const RECENT_RUNS = 10;

/** Every task the agent has started, on any card, with what its sessions reported; newest first. */
export function agentRuns(agent: string, histories: readonly CardHistory[]): AgentRunView[] {
  return histories.flatMap((history) => runsOn(agent, history)).sort((a, b) => b.at.localeCompare(a.at));
}

function runsOn(agent: string, { card, events, results }: CardHistory): AgentRunView[] {
  return card.tasks.flatMap((task) => {
    if (task.agent !== agent) return [];
    const own = events.filter((e) => 'taskId' in e && e.taskId === task.id);
    const last = own.at(-1);
    if (last === undefined || !own.some((e) => e.type === 'task.started')) return [];
    const sessions = results.filter((r) => r.taskId === task.id);
    return [
      {
        cardId: card.id,
        cardTitle: card.title,
        taskId: task.id,
        title: task.title,
        status: task.status,
        at: last.at,
        turns: sessions.reduce((sum, r) => sum + (r.turns ?? 0), 0),
        costUsd: sessions.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
        sentBack: own.filter((e) => e.type === 'task.reopened').length,
      },
    ];
  });
}

/** The agent's record over the given runs, and its latest runs. */
export function agentRecord(runs: readonly AgentRunView[]): { record: AgentRecordView; runs: AgentRunView[] } {
  const record = runs.reduce<AgentRecordView>(
    (sum, run) => ({
      tasks: sum.tasks + 1,
      done: sum.done + (run.status === 'done' ? 1 : 0),
      failed: sum.failed + (run.status === 'failed' ? 1 : 0),
      sentBack: sum.sentBack + run.sentBack,
      costUsd: sum.costUsd + run.costUsd,
    }),
    { tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 },
  );
  return { record, runs: runs.slice(0, RECENT_RUNS) };
}
