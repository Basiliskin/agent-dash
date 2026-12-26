import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { LessonDrafter, type DraftAnswer } from '../../application/sessions/ports.js';
import { failedSession, readAnswer } from './session-answer.js';
import { withoutPasswordHash } from '../../domain/remote-access.js';
import { withoutSecrets, type SecretVariables } from '../secret-variables.js';

export interface ClaudeLessonDrafterOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds the empty folder the drafting session runs in. */
  readonly dataDir: string;
  readonly model: string;
  readonly timeoutMs: number;
  /** The empty folder under `dataDir` the session runs in; "lesson-drafts" when not given. */
  readonly folder?: string;
  /** The server variables holding secrets, which the session never gets; none are held back when not given. */
  readonly secrets?: SecretVariables;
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
    const cwd = join(this.options.dataDir, this.options.folder ?? 'lesson-drafts');
    await mkdir(cwd, { recursive: true });
    const secrets = (await this.options.secrets?.()) ?? new Set<string>();
    const { stdout } = await promisify(execFile)(this.options.claudeBin, draftArgs(prompt, this.options.model), {
      cwd,
      env: withoutPasswordHash(withoutSecrets(process.env, secrets)),
      timeout: this.options.timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    }).catch((error: unknown) => {
      throw failedSession(error, 'drafting', this.options.timeoutMs);
    });
    return readAnswer(stdout, 'drafting');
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
