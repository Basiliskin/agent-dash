import { join, resolve } from 'node:path';
import { remoteAccess } from '../domain/remote-access.js';

export interface ServerConfig {
  readonly port: number;
  /**
   * A host name, besides `localhost` and `127.0.0.1`, that requests may be sent to, such as the Mac's Tailscale name.
   * Set only when remote access is on: both `AGENT_BOARD_REMOTE_HOST` and a well-formed `AGENT_BOARD_PASSWORD_HASH`.
   */
  readonly remoteHost?: string;
  /** The board's password as a scrypt hash, set exactly when {@link remoteHost} is. */
  readonly passwordHash?: string;
  /** The line the server logs at start, saying whether remote access is on, or why it is off. */
  readonly remoteAccessNote: string;
  readonly databasePath: string;
  /** Per-task settings files and the agents' npm cache and config folder. */
  readonly dataDir: string;
  readonly agentsDir: string;
  readonly templatesDir: string;
  readonly schedulesDir: string;
  readonly webhooksDir: string;
  /** Routine files (`routines/<name>.json`). */
  readonly routinesDir: string;
  /** Tool server files (`tools/<name>.json`). */
  readonly toolsDir: string;
  /** Toolchain files (`toolchains/<name>.json`). */
  readonly toolchainsDir: string;
  /** Service files (`services/<name>.json`). */
  readonly servicesDir: string;
  /** The help articles (`docs/help/<id>.md`). */
  readonly helpDir: string;
  /** The board's own folder, where a tool server's relative command starts. */
  readonly boardDir: string;
  readonly claudeBin: string;
  /** The GitHub CLI, which opens the pull request when a card is approved. */
  readonly ghBin: string;
  /** The repo a new card works on when none is given: this repo, unless set. */
  readonly defaultRepoPath: string;
  /** At most this many cards run at once; the rest wait in Ready. */
  readonly maxRunning: number;
  /** New starts wait while five-hour plan usage is at or above this share, 0 to 1. */
  readonly usageHold: number;
  /** The most one card's sessions may cost in all, in US dollars, until the user sets a default on the Settings page. */
  readonly cardCostLimitUsd: number;
  /** The turn and time limits of an agent whose agent.json sets none, until the user sets a default. */
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  /** A running task looks stuck after this many minutes without a session line. */
  readonly stuckQuietMinutes: number;
  /** A running task looks stuck after this many identical tool calls in a row. */
  readonly stuckRepeats: number;
  /** How often GitHub issues on the repo are read, in minutes; 0 turns the sync off. */
  readonly issueSyncMinutes: number;
}

/** This repo's root, from both `src/infrastructure` and `dist/infrastructure`. */
/** The address the server listens on: this machine only, never the network. */
export const LOOPBACK = '127.0.0.1';

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  const dataDir = env['AGENT_BOARD_DATA_DIR'] ?? join(REPO_ROOT, '.agent-board');
  return {
    port: Number(env['PORT'] ?? 4311),
    ...remoteAccessConfig(env),
    databasePath: env['AGENT_BOARD_DB'] ?? join(dataDir, 'board.db'),
    dataDir,
    ...folderConfig(env),
    claudeBin: env['CLAUDE_BIN'] ?? 'claude',
    ghBin: env['GH_BIN'] ?? 'gh',
    defaultRepoPath: env['AGENT_BOARD_REPO'] ?? REPO_ROOT,
    ...schedulingConfig(env),
  };
}

function remoteAccessConfig(
  env: Record<string, string | undefined>,
): Pick<ServerConfig, 'remoteHost' | 'passwordHash' | 'remoteAccessNote'> {
  const { host, passwordHash, note } = remoteAccess(env['AGENT_BOARD_REMOTE_HOST'], env['AGENT_BOARD_PASSWORD_HASH']);
  return {
    ...(host === undefined || passwordHash === undefined ? {} : { remoteHost: host, passwordHash }),
    remoteAccessNote: note,
  };
}

/** The folders of files kept in the repo: agents, chain templates, schedules, webhooks, routines, tool servers, toolchains, services and help. */
function folderConfig(
  env: Record<string, string | undefined>,
): Pick<
  ServerConfig,
  | 'agentsDir'
  | 'templatesDir'
  | 'schedulesDir'
  | 'webhooksDir'
  | 'routinesDir'
  | 'toolsDir'
  | 'toolchainsDir'
  | 'servicesDir'
  | 'helpDir'
  | 'boardDir'
> {
  return {
    agentsDir: env['AGENT_BOARD_AGENTS_DIR'] ?? join(REPO_ROOT, 'agents'),
    templatesDir: env['AGENT_BOARD_TEMPLATES_DIR'] ?? join(REPO_ROOT, 'templates'),
    schedulesDir: env['AGENT_BOARD_SCHEDULES_DIR'] ?? join(REPO_ROOT, 'schedules'),
    webhooksDir: env['AGENT_BOARD_WEBHOOKS_DIR'] ?? join(REPO_ROOT, 'webhooks'),
    routinesDir: env['AGENT_BOARD_ROUTINES_DIR'] ?? join(REPO_ROOT, 'routines'),
    toolsDir: env['AGENT_BOARD_TOOLS_DIR'] ?? join(REPO_ROOT, 'tools'),
    toolchainsDir: env['AGENT_BOARD_TOOLCHAINS_DIR'] ?? join(REPO_ROOT, 'toolchains'),
    servicesDir: env['AGENT_BOARD_SERVICES_DIR'] ?? join(REPO_ROOT, 'services'),
    helpDir: env['AGENT_BOARD_HELP_DIR'] ?? join(REPO_ROOT, 'docs', 'help'),
    boardDir: REPO_ROOT,
  };
}

function schedulingConfig(
  env: Record<string, string | undefined>,
): Pick<
  ServerConfig,
  | 'maxRunning'
  | 'usageHold'
  | 'cardCostLimitUsd'
  | 'maxTurns'
  | 'timeLimitMinutes'
  | 'stuckQuietMinutes'
  | 'stuckRepeats'
  | 'issueSyncMinutes'
> {
  return {
    maxRunning: Number(env['AGENT_BOARD_MAX_RUNNING'] ?? 3),
    usageHold: Number(env['AGENT_BOARD_USAGE_HOLD'] ?? 0.8),
    cardCostLimitUsd: Number(env['AGENT_BOARD_CARD_COST_LIMIT_USD'] ?? 5),
    maxTurns: Number(env['AGENT_BOARD_MAX_TURNS'] ?? 80),
    timeLimitMinutes: Number(env['AGENT_BOARD_TIME_LIMIT_MINUTES'] ?? 45),
    stuckQuietMinutes: Number(env['AGENT_BOARD_STUCK_QUIET_MINUTES'] ?? 5),
    stuckRepeats: Number(env['AGENT_BOARD_STUCK_REPEATS'] ?? 5),
    issueSyncMinutes: Number(env['AGENT_BOARD_ISSUE_SYNC_MINUTES'] ?? 5),
  };
}
