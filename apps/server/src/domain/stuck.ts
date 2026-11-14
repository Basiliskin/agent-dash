import type { SessionLineView, StuckReason } from '@agent-board/events';

/** When a running task looks stuck. Both are server config. */
export interface StuckLimits {
  /** No session line for this long. */
  readonly quietMs: number;
  /** This many identical tool calls in a row. */
  readonly repeats: number;
}

/**
 * How long the task has been quiet: since its last session line, or since its current run began if that is
 * later (a resumed task is not quiet from before its pause).
 */
export function quietMs(lines: readonly SessionLineView[], currentRunMs: number, now: string): number {
  const last = lines.at(-1)?.at;
  return last === undefined ? currentRunMs : Math.min(Date.parse(now) - Date.parse(last), currentRunMs);
}

/** The agent's messages: each stored line of its output holding words or tool calls is one turn. */
export function turnCount(lines: readonly SessionLineView[]): number {
  const turns = lines.filter((l) => l.kind === 'assistant_text' || l.kind === 'tool_call');
  return new Set(turns.map((l) => l.id.split('.')[0])).size;
}

/** What the task did and said last: the text of its latest tool call and of its latest message, when it has them. */
export function latestActivity(lines: readonly SessionLineView[]): { now?: string; said?: string } {
  const now = lines.filter((l) => l.kind === 'tool_call').at(-1)?.text;
  const said = lines.filter((l) => l.kind === 'assistant_text').at(-1)?.text;
  return { ...(now === undefined ? {} : { now }), ...(said === undefined ? {} : { said }) };
}

/** Why a running task looks stuck, from its session lines and how long it has been quiet; undefined if it does not. */
export function stuckReason(
  lines: readonly SessionLineView[],
  quiet: number,
  limits: StuckLimits,
): StuckReason | undefined {
  if (quiet >= limits.quietMs) return 'quiet';
  const calls = lines.filter((l) => l.kind === 'tool_call').slice(-limits.repeats);
  const same = calls.every((c) => c.toolName === calls[0]?.toolName && c.text === calls[0]?.text);
  return calls.length === limits.repeats && same ? 'looping' : undefined;
}
