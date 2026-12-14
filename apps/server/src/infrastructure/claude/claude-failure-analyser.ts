import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FailureAnalyser, type DraftAnswer } from '../../application/sessions/ports.js';
import { NO_SERVERS } from './session-settings.js';
import { readAnswer } from './session-answer.js';
import { withoutPasswordHash } from '../../domain/remote-access.js';

export interface ClaudeFailureAnalyserOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds the analysis's settings file, next to its checkout. */
  readonly dir: string;
  readonly model: string;
  readonly maxTurns: number;
  readonly timeoutMs: number;
}

/** The only tools the analysis gets: it reads main, nothing else. */
export const ANALYSIS_TOOLS = ['Read', 'Glob', 'Grep'];

/**
 * Runs the failure analysis as one `claude` session in the checkout of main: read tools only, allowed only inside the
 * checkout, the sandbox on, no web, none of the user's settings, hooks or tool servers, and the session not saved.
 * The settings file is removed afterwards.
 */
export class ClaudeFailureAnalyser extends FailureAnalyser {
  constructor(private readonly options: ClaudeFailureAnalyserOptions) {
    super();
  }

  async analyse(input: { analysisId: string; prompt: string; checkoutPath: string }): Promise<DraftAnswer> {
    const { claudeBin, dir, model, maxTurns, timeoutMs } = this.options;
    await mkdir(dir, { recursive: true });
    const settingsPath = join(dir, `${input.analysisId}-failure-analysis.json`);
    await writeFile(settingsPath, JSON.stringify(analysisSettings(input.checkoutPath), null, 2));
    try {
      const args = analysisArgs({ prompt: input.prompt, settingsPath, model, maxTurns });
      const { stdout } = await promisify(execFile)(claudeBin, args, {
        cwd: input.checkoutPath,
        env: withoutPasswordHash(process.env),
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
      });
      return readAnswer(stdout, 'failure analysis');
    } finally {
      await rm(settingsPath, { force: true });
    }
  }
}

/**
 * The analysis's settings file. The read tools run outside the sandbox, so their permission is limited to the
 * checkout; every tool that writes, runs commands or reaches the web is denied, and the sandbox may write nowhere.
 */
export function analysisSettings(checkoutPath: string): object {
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [] },
      filesystem: { denyRead: ['~/'], allowRead: [checkoutPath], allowWrite: [] },
    },
    permissions: {
      allow: [`Read(/${checkoutPath}/**)`],
      deny: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch'],
    },
  };
}

/**
 * The analysis's flags. `--setting-sources local` leaves out the user's settings and the checkout's
 * `.claude/settings.json` with its hooks; the checkout is fresh, so it has no local settings of its own.
 */
export function analysisArgs(input: {
  prompt: string;
  settingsPath: string;
  model: string;
  maxTurns: number;
}): string[] {
  return [
    '-p',
    input.prompt,
    '--output-format',
    'json',
    '--model',
    input.model,
    '--max-turns',
    String(input.maxTurns),
    '--tools',
    ANALYSIS_TOOLS.join(','),
    '--permission-mode',
    'dontAsk',
    '--settings',
    input.settingsPath,
    '--setting-sources',
    'local',
    '--strict-mcp-config',
    '--mcp-config',
    NO_SERVERS,
    '--no-session-persistence',
  ];
}
