import type { DraftAnswer } from '../../application/sessions/ports.js';

/**
 * A `--output-format json` session's result, printed as one JSON document: its text and cost. A session that ended
 * with an error, or printed no result, rejects with "The <what> session failed: …".
 */
export function readAnswer(stdout: string, what: string): DraftAnswer {
  const result = JSON.parse(stdout) as { is_error?: unknown; result?: unknown; total_cost_usd?: unknown };
  if (result.is_error === true || typeof result.result !== 'string') {
    const why = typeof result.result === 'string' ? result.result : 'no result';
    throw new Error(`The ${what} session failed: ${why}`);
  }
  const costUsd = typeof result.total_cost_usd === 'number' ? result.total_cost_usd : 0;
  return { text: result.result, costUsd };
}

/** What a failed `execFile` rejects with, as far as it is read here. */
interface ExecFailure {
  readonly message: string;
  /** The exit code; a word such as "ENOENT" when the program did not start or printed too much. */
  readonly code?: number | string | null;
  /** True when it was stopped at the time limit. */
  readonly killed?: boolean;
  readonly signal?: string | null;
  readonly stdout?: string;
  readonly stderr?: string;
}

/** How much of what a failed session printed on stderr its reason repeats. */
const STDERR_LIMIT = 300;

/**
 * Why a session run with `execFile` failed, in one short message. Node's own message is not used when the program ran:
 * it repeats the whole command, prompt included.
 */
export function failedSession(error: unknown, what: string, timeoutMs: number): Error {
  const failure = error as ExecFailure;
  if (failure.killed === true) return new Error(`The ${what} session took longer than ${duration(timeoutMs)}`);
  const why = typeof failure.code === 'string' ? failure.message : exitReason(failure);
  return new Error(`The ${what} session failed: ${why}`);
}

/** The reason `claude` printed as its result, else the last line it wrote to stderr, else how it ended. */
function exitReason({ stdout, stderr, code, signal }: ExecFailure): string {
  const printed = printedResult(stdout ?? '') ?? stderr?.trim().split('\n').at(-1)?.slice(0, STDERR_LIMIT);
  if (printed) return printed;
  return typeof code === 'number'
    ? `claude ended with exit code ${String(code)}`
    : `claude was ended by ${String(signal)}`;
}

function printedResult(stdout: string): string | undefined {
  try {
    const { result } = JSON.parse(stdout) as { result?: unknown };
    return typeof result === 'string' ? result : undefined;
  } catch {
    return undefined;
  }
}

function duration(ms: number): string {
  return ms < 60_000 ? `${String(ms / 1000)} seconds` : `${String(ms / 60_000)} minutes`;
}
