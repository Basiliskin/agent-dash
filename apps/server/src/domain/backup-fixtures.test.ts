// A backup and two boards, the one it came from and a fresh one, shared by the backup tests. Not a test suite itself.
import type { BackupFile, BackupProject } from '@agent-board/events';
import type { BoardSettings, FullProject } from './backup.js';

export const RENTBOOK: FullProject = {
  name: 'rentbook',
  description: 'Rentals',
  folder: '/Users/me/code/rentbook',
  color: '#ea580c',
  issues: { on: true, chain: 'build', jira: { site: 'acme.atlassian.net', key: 'RENT' } },
  toolServers: ['playwright'],
  toolchains: ['rust'],
  buildPerTask: false,
  services: ['mysql'],
  review: {
    steps: [{ agent: 'reviewer' }, { agent: 'security-reviewer', strictness: 'strict' }],
    strictness: 'normal',
  },
};

/** The same project as a board older than services backed it up. */
export const RENTBOOK_BEFORE_SERVICES = Object.fromEntries(
  Object.entries(RENTBOOK).filter(([key]) => key !== 'services'),
) as unknown as BackupProject;

export const SCRATCH: FullProject = {
  name: 'scratch',
  description: '',
  folder: '/Users/me/code/scratch',
  issues: { on: false, chain: 'build' },
  toolServers: [],
  toolchains: [],
  buildPerTask: false,
  services: [],
  review: { steps: [], strictness: 'normal' },
};

/** The board on the Mac a backup came from. */
export const OLD_BOARD: BoardSettings = {
  auto: true,
  limits: { defaults: { maxTurns: 80, taskCostUsd: 2 }, agents: { builder: { timeLimitMinutes: 30 } } },
  projects: [
    { ...RENTBOOK, id: 'p1' },
    { ...SCRATCH, id: 'p2' },
  ],
  schedules: [
    {
      name: 'nightly',
      fields: { cron: '0 3 * * *', title: 'Audit', goal: 'Audit it', work: 'repo', template: 'audit' },
    },
  ],
  webhooks: [
    {
      name: 'sentry',
      fields: { title: 'Look', goal: 'Look into it', work: 'repo', project: 'rentbook', agent: 'investigator' },
    },
    { name: 'ci', secretEnv: 'CI_HOOK_SECRET', fields: { title: 'CI', goal: 'Fix CI', work: 'general' } },
  ],
};

/** A fresh board on another Mac: Auto off, nothing set, and a scratch project of its own. */
export const NEW_BOARD: BoardSettings = {
  auto: false,
  limits: { defaults: {}, agents: {} },
  projects: [{ ...SCRATCH, folder: '/Users/me/workspace/scratch', id: 'n1' }],
  schedules: [],
  webhooks: [],
};

export const SEALED = { kdf: 'scrypt', n: 2, r: 1, p: 1, salt: 's', iv: 'i', tag: 't', data: 'd' } as const;

/** A backup of everything on the old board, secrets locked. */
export const FILE: BackupFile = {
  format: 'agent-board-backup',
  version: 1,
  madeAt: '2026-12-14T10:00:00.000Z',
  settings: {
    auto: true,
    limits: { defaults: { maxTurns: 80, taskCostUsd: 2 }, agents: { builder: { timeLimitMinutes: 30 } } },
  },
  projects: [RENTBOOK, SCRATCH],
  schedules: OLD_BOARD.schedules.map((s) => ({ ...s })),
  webhooks: OLD_BOARD.webhooks.map((w) => ({ ...w })),
  secrets: { ...SEALED },
};

/** The old board's secrets: one webhook secret it keeps, and its env file. */
export const OLD_SECRETS = {
  webhooks: { sentry: 'old-sentry-secret' },
  env: { AGENT_BOARD_REMOTE_HOST: 'pro.tail.ts.net', ATLASSIAN_TOKEN: 'tok-1' },
};
