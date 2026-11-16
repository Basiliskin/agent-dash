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
