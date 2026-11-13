import { join, resolve } from 'node:path';

export interface ServerConfig {
  readonly port: number;
  /** The board's address, allowed to call the server from the browser. */
  readonly boardOrigin: string;
  readonly databasePath: string;
  /** Per-task settings files and the agents' npm cache and config folder. */
  readonly dataDir: string;
  readonly agentsDir: string;
  readonly claudeBin: string;
  /** The GitHub CLI, which opens the pull request when a card is approved. */
  readonly ghBin: string;
  /** The repo a new card works on when none is given: this repo, unless set. */
  readonly defaultRepoPath: string;
}

/** This repo's root, from both `src/infrastructure` and `dist/infrastructure`. */
const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  const dataDir = env['AGENT_BOARD_DATA_DIR'] ?? join(REPO_ROOT, '.agent-board');
  return {
    port: Number(env['PORT'] ?? 3001),
    boardOrigin: env['BOARD_ORIGIN'] ?? 'http://localhost:3000',
    databasePath: env['AGENT_BOARD_DB'] ?? join(dataDir, 'board.db'),
    dataDir,
    agentsDir: env['AGENT_BOARD_AGENTS_DIR'] ?? join(REPO_ROOT, 'agents'),
    claudeBin: env['CLAUDE_BIN'] ?? 'claude',
    ghBin: env['GH_BIN'] ?? 'gh',
    defaultRepoPath: env['AGENT_BOARD_REPO'] ?? REPO_ROOT,
  };
}
