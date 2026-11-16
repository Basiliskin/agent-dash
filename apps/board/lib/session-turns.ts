import type { SessionLineView } from '@agent-board/events';
import { describeLine } from './card-detail';
import { duration } from './fleet';

/** One tool call and its output, or one other line of the session that is not the agent speaking. */
export interface ToolUse {
  readonly id: string;
  /** The tool's name, or what kind of line it is: "Bash", "Denied", "Usage". */
  readonly label: string;
  /** The first line of the call, short enough for one row. */
  readonly summary: string;
  /** The whole call. */
  readonly call: string;
  readonly output?: string;
  readonly at: number;
  /** When its output arrived. */
  readonly endAt?: number;
  readonly isError: boolean;
  /** A tool call whose output has not arrived yet. */
  readonly waiting: boolean;
}

/** One message from the agent and the tool uses after it, until it speaks again; tool uses newest first. */
export interface Turn {
  readonly id: string;
  /** What the agent said, or the session's result; missing for tool uses before the agent first spoke. */
  readonly said?: { readonly text: string; readonly firstLine: string; readonly isResult: boolean };
  readonly toolUses: readonly ToolUse[];
  readonly start: number;
  /** From the turn's start to the latest end of its tool uses. */
  readonly spanMs: number;
  readonly errors: number;
}

export interface TurnFilter {
  readonly errorsOnly: boolean;
  readonly search: string;
}

const SUMMARY_LENGTH = 140;

function firstLine(text: string): string {
  const line = text.split('\n').find((l) => l.trim() !== '') ?? '';
  return line.length > SUMMARY_LENGTH ? `${line.slice(0, SUMMARY_LENGTH)}…` : line;
}

interface Building {
  id: string;
  said?: Turn['said'];
  start: number;
  uses: ToolUse[];
}

function toolCall(line: SessionLineView): ToolUse {
  const name = line.toolName ?? line.text.split(/\s/, 1).join('');
  const call = line.text.startsWith(name) ? line.text.slice(name.length).trim() : line.text;
  return {
    id: line.id,
    label: name,
    summary: firstLine(call),
    call,
    at: Date.parse(line.at),
    isError: false,
    waiting: true,
  };
}

function otherLine(line: SessionLineView): ToolUse {
  const { label, tone } = describeLine(line);
  const isError = tone === 'error' || line.kind === 'permission_denied';
  return {
    id: line.id,
    label,
    summary: firstLine(line.text),
    call: line.text,
    at: Date.parse(line.at),
    isError,
    waiting: false,
  };
}

/** Pairs an output with the oldest call still waiting, so parallel calls pair in the order they were made. */
function withOutput(uses: ToolUse[], line: SessionLineView): boolean {
  const index = uses.findIndex((u) => u.waiting);
  const call = uses[index];
  if (!call) return false;
  uses[index] = {
    ...call,
    output: line.text,
    endAt: Date.parse(line.at),
    isError: line.isError === true,
    waiting: false,
  };
  return true;
}

/** The turn a line that is not the agent speaking belongs to: the latest, or a new one before the agent first spoke. */
function currentTurn(turns: Building[], line: SessionLineView): Building {
  const last = turns.at(-1);
  if (last) return last;
  const first: Building = { id: line.id, start: Date.parse(line.at), uses: [] };
  turns.push(first);
  return first;
}

function build(lines: readonly SessionLineView[]): Building[] {
  const turns: Building[] = [];
  for (const line of lines) {
    if (line.kind === 'assistant_text' || line.kind === 'result') {
      const said = { text: line.text, firstLine: firstLine(line.text), isResult: line.kind === 'result' };
      turns.push({ id: line.id, said, start: Date.parse(line.at), uses: [] });
      continue;
    }
    const turn = currentTurn(turns, line);
    if (line.kind === 'tool_result' && withOutput(turn.uses, line)) continue;
    turn.uses.push(line.kind === 'tool_call' ? toolCall(line) : otherLine(line));
  }
  return turns;
}

function finish(turn: Building): Turn {
  const { start } = turn;
  const end = Math.max(start, ...turn.uses.map((u) => u.endAt ?? u.at));
  return {
    id: turn.id,
    ...(turn.said && { said: turn.said }),
    toolUses: [...turn.uses].reverse(),
    start,
    spanMs: end - start,
    errors: turn.uses.filter((u) => u.isError).length,
  };
}

function useMatches(use: ToolUse, wanted: string): boolean {
  return `${use.label} ${use.call} ${use.output ?? ''}`.toLowerCase().includes(wanted);
}

/**
 * Narrows a turn: only failed tool uses when asked, and only tool uses matching the search unless what the agent
 * said matches. A turn left with nothing to show is dropped.
 */
function narrow(turn: Turn, filter: TurnFilter): Turn | undefined {
  const wanted = filter.search.trim().toLowerCase();
  const saidMatches = wanted === '' || (turn.said?.text.toLowerCase().includes(wanted) ?? false);
  const toolUses = turn.toolUses.filter(
    (u) => (!filter.errorsOnly || u.isError) && (saidMatches || useMatches(u, wanted)),
  );
  if (filter.errorsOnly && toolUses.length === 0) return undefined;
  if (!saidMatches && toolUses.length === 0) return undefined;
  return { ...turn, toolUses };
}

/** A task's session as turns, newest first, narrowed by the filter. */
export function sessionTurns(lines: readonly SessionLineView[], filter: TurnFilter): Turn[] {
  return build(lines)
    .map(finish)
    .reverse()
    .flatMap((turn) => narrow(turn, filter) ?? []);
}

/** How many turns, tool calls and failed tool uses the whole session has, before any filter. */
export function sessionTotals(lines: readonly SessionLineView[]): { turns: number; tools: number; errors: number } {
  const turns = build(lines).map(finish);
  return {
    turns: turns.length,
    tools: lines.filter((l) => l.kind === 'tool_call').length,
    errors: turns.reduce((sum, t) => sum + t.errors, 0),
  };
}

/** "1 tool", "3 tools". */
export function plural(n: number, word: string): string {
  return `${String(n)} ${word}${n === 1 ? '' : 's'}`;
}

/** A turn in a few words: "3 tools · 1 error · 42s". */
export function turnMeta(turn: Turn): string {
  const parts = [plural(turn.toolUses.length, 'tool')];
  if (turn.errors > 0) parts.push(plural(turn.errors, 'error'));
  parts.push(duration(turn.spanMs));
  return parts.join(' · ');
}

/** How long a tool use took, or has been waiting for its output so far; nothing for lines that are not calls. */
export function toolUseTime(use: ToolUse, now: number): string {
  if (use.waiting) return duration(now - use.at);
  return use.endAt === undefined ? '' : duration(use.endAt - use.at);
}

/** The time of day a turn started, as hours, minutes and seconds. */
export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
