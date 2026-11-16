import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { LessonDrafter, type DraftAnswer } from '../../application/sessions/ports.js';

export interface ClaudeLessonDrafterOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds the empty folder the drafting session runs in. */
  readonly dataDir: string;
  readonly model: string;
  readonly timeoutMs: number;
}

/**
 * Drafts a lesson in one turn of `claude`, with no tools, none of the user's settings or connected tools,
 * in an empty folder, and without saving the session.
 */
export class ClaudeLessonDrafter extends LessonDrafter {
  constructor(private readonly options: ClaudeLessonDrafterOptions) {
    super();
  }

  async draft(prompt: string): Promise<DraftAnswer> {
    const cwd = join(this.options.dataDir, 'lesson-drafts');
    await mkdir(cwd, { recursive: true });
    const { stdout } = await promisify(execFile)(this.options.claudeBin, draftArgs(prompt, this.options.model), {
      cwd,
      timeout: this.options.timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    return readAnswer(stdout);
  }
}

export function draftArgs(prompt: string, model: string): string[] {
  return [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--model',
    model,
    '--max-turns',
    '1',
    '--tools',
    '',
    '--permission-mode',
    'dontAsk',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--no-session-persistence',
  ];
}

/** The session's result, printed as one JSON document: its text and cost. A session that ended with an error rejects. */
function readAnswer(stdout: string): DraftAnswer {
  const result = JSON.parse(stdout) as { is_error?: unknown; result?: unknown; total_cost_usd?: unknown };
  if (result.is_error === true || typeof result.result !== 'string') {
    const why = typeof result.result === 'string' ? result.result : 'no result';
    throw new Error(`The drafting session failed: ${why}`);
  }
  const costUsd = typeof result.total_cost_usd === 'number' ? result.total_cost_usd : 0;
  return { text: result.result, costUsd };
}
