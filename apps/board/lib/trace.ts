import type { TraceEntryView } from '@agent-board/events';

/** What a session cost, for a trace line: "4 turns · 1m 5s · $0.12". Empty for an entry that is not a session. */
export function sessionStats(entry: TraceEntryView): string {
  const parts = [
    entry.turns === undefined ? undefined : `${String(entry.turns)} turns`,
    entry.durationMs === undefined ? undefined : duration(entry.durationMs),
    entry.costUsd === undefined ? undefined : `$${entry.costUsd.toFixed(2)}`,
  ];
  return parts.filter((p) => p !== undefined).join(' · ');
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${String(seconds)}s` : `${String(minutes)}m ${String(seconds % 60)}s`;
}

/** The time of a trace entry, as the viewer's clock shows it. */
export function traceTime(entry: TraceEntryView, locale?: string): string {
  return new Date(entry.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** The total cost of every session in the trace, or undefined when none reported one. */
export function totalCost(trace: readonly TraceEntryView[]): number | undefined {
  const costs = trace.flatMap((e) => (e.costUsd === undefined ? [] : [e.costUsd]));
  return costs.length === 0 ? undefined : costs.reduce((sum, cost) => sum + cost, 0);
}
