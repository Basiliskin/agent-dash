import type { AgentView, CapacityView } from '@agent-board/events';

/** One line on how full the board is, such as "Running 2 of 3 · plan usage 45%". */
export function capacityLine(capacity: CapacityView): string {
  const parts = [`Running ${String(capacity.running)} of ${String(capacity.limit)}`];
  if (capacity.fiveHourUtilization !== undefined) {
    parts.push(`plan usage ${String(Math.round(capacity.fiveHourUtilization * 100))}%`);
  }
  if (capacity.heldForUsage) parts.push('new starts wait until plan usage resets');
  return parts.join(' · ');
}

/** An agent's limits in a few words, such as "40 turns · 20 min · web". */
export function agentLimits(agent: Pick<AgentView, 'maxTurns' | 'timeLimitMinutes' | 'web' | 'model'>): string {
  const parts = [`${String(agent.maxTurns)} turns`, `${String(agent.timeLimitMinutes)} min`];
  if (agent.web) parts.push('web');
  if (agent.model !== undefined) parts.push(agent.model);
  return parts.join(' · ');
}
