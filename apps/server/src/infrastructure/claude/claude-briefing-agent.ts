import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { BriefingProblem } from '@agent-board/events';
import { BriefingAgent, type BriefingAgentInput } from '../../application/routines/ports.js';
import type { ToolServer } from '../../application/tool-server-ports.js';
import type { BriefingSession } from '../../domain/briefing.js';
import { withoutPasswordHash } from '../../domain/remote-access.js';
import { endGroup, stopGroup } from '../limited-command.js';
import { ghReadServer } from '../routines/gh-read-server.js';
import { withoutSecrets, type SecretVariables } from '../secret-variables.js';
import { mcpConfig } from './session-settings.js';

export interface ClaudeBriefingAgentOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  readonly ghBin: string;
  /** Holds one folder per briefing while it is made. */
  readonly dir: string;
  readonly maxTurns: number;
  readonly timeoutMs: number;
  /** The server variables holding secrets, which the session never gets. */
  readonly secrets: SecretVariables;
}

/** The built-in tools a session could change something with, or reach past its sources; it is given none at all. */
const DENIED = ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch'];

/** A stream-json line, as far as it is read here. */
interface Line {
  readonly type?: unknown;
  readonly subtype?: unknown;
  readonly mcp_servers?: unknown;
  readonly tools?: unknown;
  readonly is_error?: unknown;
  readonly result?: unknown;
  readonly total_cost_usd?: unknown;
}

/**
 * Makes a briefing in one read-only `claude` session. It gets none of Claude Code's own tools, so no shell and no
 * files: only the board's `gh` tool (`gh-read-server.ts`) and the Jira tools it is handed, and its briefing is its
 * answer. It runs in an empty folder, with no settings of the user's or a checkout's, and is not saved. The files
 * made for it, one of which holds the Jira token, are deleted afterwards, and any a crash left behind at the next start.
 */
export class ClaudeBriefingAgent extends BriefingAgent implements OnModuleInit, OnApplicationShutdown {
  private readonly running = new Set<ChildProcess>();
  private stopping = false;

  constructor(private readonly options: ClaudeBriefingAgentOptions) {
    super();
  }

  /** Before any briefing begins: those start once every module is ready. */
  onModuleInit(): void {
    this.deleteFiles();
  }

  async run(input: BriefingAgentInput): Promise<BriefingSession> {
    const folder = join(this.options.dir, input.briefingId);
    try {
      const session = await this.runIn(folder, input);
      if (session !== undefined) return session;
    } catch (error) {
      // A shutdown deletes the folder while its files are being written, so a write may fail.
      if (!this.stopping) throw error;
    } finally {
      // Also after a shutdown, whose own delete may have come before the last file was written.
      await rm(folder, { recursive: true, force: true });
    }
    // A server shutting down leaves the briefing to its next start, which records it as cut off.
    return new Promise(() => undefined);
  }

  onApplicationShutdown(): void {
    this.stopping = true;
    for (const child of this.running) stopGroup(child.pid, 'SIGTERM');
    // The process may end before the runs delete their own files, one of which holds the Jira token.
    this.deleteFiles();
  }

  private deleteFiles(): void {
    rmSync(this.options.dir, { recursive: true, force: true });
  }

  /** Runs the session with its files in `folder`; gives nothing when the server is shutting down. */
  private async runIn(folder: string, input: BriefingAgentInput): Promise<BriefingSession | undefined> {
    if (this.stopping) return undefined;
    const servers = [
      ...(input.github ? [ghReadServer(this.options.ghBin)] : []),
      ...(input.jira === undefined ? [] : [input.jira]),
    ];
    const cwd = join(folder, 'work');
    const files = { settings: join(folder, 'settings.json'), mcp: join(folder, 'mcp.json') };
    await mkdir(cwd, { recursive: true, mode: 0o700 });
    await writeFile(files.settings, JSON.stringify(briefingSettings(servers)));
    await writeFile(files.mcp, mcpConfig(servers, { outputDir: cwd }), { mode: 0o600 });
    const env = withoutPasswordHash(withoutSecrets(process.env, await this.options.secrets()));
    const args = briefingArgs(input, files, this.options.maxTurns);
    // Tool search would hide the tools behind a built-in tool the session does not get.
    return this.session(args, cwd, { ...env, ENABLE_TOOL_SEARCH: 'false' }, servers);
  }

  private session(
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    servers: readonly ToolServer[],
  ): Promise<BriefingSession | undefined> {
    return new Promise((resolve) => {
      if (this.stopping) {
        resolve(undefined);
        return;
      }
      const child = spawn(this.options.claudeBin, args, {
        cwd,
        env,
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      this.running.add(child);
      let init: Line = {};
      const settle = (session: BriefingSession) => {
        if (!this.running.delete(child)) return;
        clearTimeout(timer);
        endGroup(child.pid);
        resolve(this.stopping ? undefined : session);
      };
      const timer = setTimeout(() => {
        settle({ kind: 'failed', reason: 'time_limit', message: 'it ran out of time' });
      }, this.options.timeoutMs);
      child.on('error', ({ message }) => {
        settle({ kind: 'failed', reason: 'not_started', message });
      });
      const lines = createInterface({ input: child.stdout });
      lines.on('line', (text) => {
        const line = parse(text);
        if (line.type === 'system' && line.subtype === 'init') init = line;
        if (line.type === 'result') settle(sessionOf(line, missingSources(init, servers)));
      });
      // Once every line is read; after a result, this changes nothing.
      lines.on('close', () => {
        settle({ kind: 'failed', reason: 'error', message: 'it ended without an answer' });
      });
    });
  }
}

/** The session's permission rules: the listed tools of its servers, and nothing else. */
export function briefingSettings(servers: readonly ToolServer[]): object {
  return {
    permissions: {
      allow: servers.flatMap((server) => server.tools.map((tool) => `mcp__${server.name}__${tool}`)),
      deny: DENIED,
    },
  };
}

/**
 * The session's flags. `--tools ""` takes away every built-in tool; `dontAsk` denies any tool not allowed by name.
 * `--setting-sources ""` loads no settings file but the board's own from `--settings`. Not `local`: the session's
 * folder is by default inside the board's checkout, whose `.claude/settings.local.json` could allow Jira's write tools
 * and run its hooks.
 */
export function briefingArgs(
  input: Pick<BriefingAgentInput, 'prompt' | 'model' | 'costLimitUsd'>,
  files: { settings: string; mcp: string },
  maxTurns: number,
): string[] {
  return [
    ...['-p', input.prompt, '--output-format', 'stream-json', '--verbose'],
    ...['--model', input.model, '--max-turns', String(maxTurns), '--max-budget-usd', String(input.costLimitUsd)],
    ...['--tools', '', '--permission-mode', 'dontAsk', '--settings', files.settings, '--setting-sources', ''],
    ...['--strict-mcp-config', '--mcp-config', files.mcp, '--no-session-persistence'],
  ];
}

function parse(text: string): Line {
  try {
    const line: unknown = JSON.parse(text);
    return typeof line === 'object' && line !== null ? line : {};
  } catch {
    return {};
  }
}

function sessionOf(line: Line, failed: readonly BriefingProblem[]): BriefingSession {
  const cost = typeof line.total_cost_usd === 'number' ? { costUsd: line.total_cost_usd } : {};
  if (line.is_error !== true && line.subtype === 'success' && typeof line.result === 'string') {
    return { kind: 'answered', text: line.result, failed, ...cost };
  }
  const message = typeof line.result === 'string' ? line.result : String(line.subtype);
  return { kind: 'failed', reason: reasonOf(line.subtype), message, ...cost };
}

function reasonOf(subtype: unknown): 'cost_limit' | 'turn_limit' | 'error' {
  if (subtype === 'error_max_budget_usd') return 'cost_limit';
  return subtype === 'error_max_turns' ? 'turn_limit' : 'error';
}

/**
 * The sources whose server did not connect, or connected without any tool the session may use, by the session's first
 * line. Atlassian's server does the second for an ordinary API token.
 */
function missingSources(init: Line, servers: readonly ToolServer[]): BriefingProblem[] {
  const states = Array.isArray(init.mcp_servers) ? (init.mcp_servers as { name?: unknown; status?: unknown }[]) : [];
  const tools: unknown[] = Array.isArray(init.tools) ? init.tools : [];
  return servers.flatMap(({ name, tools: listed }) => {
    const status = states.find((server) => server.name === name)?.status;
    const offered = listed.some((tool) => tools.includes(`mcp__${name}__${tool}`));
    if (status === undefined || status === 'pending' || (status === 'connected' && offered)) return [];
    return [name === 'github' ? GITHUB_MISSING : jiraMissing(status === 'connected')];
  });
}

const GITHUB_MISSING: BriefingProblem = {
  source: 'github',
  what: "GitHub could not be read: the board's gh tool did not start.",
  steps: ['Restart the board, then press Run now.'],
};

function jiraMissing(connected: boolean): BriefingProblem {
  return {
    source: 'jira',
    what: connected
      ? "Jira could not be read: Atlassian's MCP server took the token but offers it none of Jira's read tools."
      : "Jira could not be read: Atlassian's MCP server did not accept the connection.",
    steps: [
      'Check JIRA_EMAIL and JIRA_API_TOKEN in the env file, and restart the board after a change.',
      "If they are right, ask your Atlassian admin to allow API tokens for Atlassian's MCP server.",
    ],
  };
}
