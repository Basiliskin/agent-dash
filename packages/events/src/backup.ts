/** Backups: the board's settings in one file, to restore on another Mac. Types only. */

import type { EventId, IsoTimestamp } from './base.js';
import type { AgentLimitValues, DefaultLimitValues } from './limits.js';
import type { ProjectIssueSettings, ProjectReview } from './projects.js';
import type { ScheduleFields, TriggerFields } from './triggers.js';

/** What the user ticked to go in a backup. Secrets go in only with a passphrase. */
export interface BackupPicks {
  /** Auto, the default limits and each agent's limits. */
  settings: boolean;
  /** The active projects with their settings; archived projects stay out. */
  projects: boolean;
  schedules: boolean;
  webhooks: boolean;
  /** The webhook secrets the board keeps and the board's env file, locked with a passphrase. */
  secrets: boolean;
}

/** A project as a backup holds it: everything the Projects page sets, and the folder it had on the Mac it came from. */
export interface BackupProject {
  name: string;
  description: string;
  folder: string;
  color?: string;
  issues: ProjectIssueSettings;
  toolServers: string[];
  toolchains: string[];
  buildPerTask: boolean;
  /** The services ticked; absent in a backup made before services, which then leaves the board's own ticks alone. */
  services?: string[];
  review: ProjectReview;
}

/** A webhook as a backup holds it: its card, and the variable its secret is in when the board does not keep it. */
export interface BackupWebhook {
  name: string;
  secretEnv?: string;
  fields: TriggerFields;
}

/** The secrets, locked with a key made from the passphrase (scrypt, then AES-256-GCM). Base64 throughout. */
export interface SealedSecrets {
  kdf: 'scrypt';
  /** scrypt's cost, block size and parallelism, so a later board can open an older file. */
  n: number;
  r: number;
  p: number;
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

/** A backup file. Each part is there only when it was picked. */
export interface BackupFile {
  format: 'agent-board-backup';
  version: 1;
  madeAt: IsoTimestamp;
  settings?: {
    auto: boolean;
    limits: { defaults: DefaultLimitValues; agents: Record<string, AgentLimitValues> };
  };
  projects?: BackupProject[];
  schedules?: { name: string; fields: ScheduleFields }[];
  webhooks?: BackupWebhook[];
  secrets?: SealedSecrets;
}

/** The part of the board a restore item belongs to. */
export type RestoreGroup = 'settings' | 'projects' | 'schedules' | 'webhooks' | 'secrets';

/** Where a project's folder is on this Mac: at the same path, at another found by its name, or nowhere. */
export type FolderStatus = 'found' | 'moved' | 'missing';

/** One thing a restore can bring back, compared with this board. */
export interface RestoreItemView {
  /** Unique in the preview, such as `project:rentbook`; the restore names what it takes by it. */
  key: string;
  group: RestoreGroup;
  /** What the user reads, such as "rentbook" or "builder's limits". */
  name: string;
  /** A short account of the backup's value. Never a secret's value. */
  backup: string;
  /** The same of this board's, absent when this board has none. */
  here?: string;
  /** `new`: only the backup has it; `differs`: both have it, unlike; `same`: nothing to do. */
  kind: 'new' | 'differs' | 'same';
  /** What the restore does unless the user changes it: take the backup's, or keep this board's. */
  take: boolean;
  /** A project only this board lacks: where its folder looks to be here, and where it was. */
  folder?: { status: FolderStatus; path: string; was: string };
}

/** What restoring a backup would do. */
export interface RestorePreviewView {
  madeAt: IsoTimestamp;
  /** `locked`: the file holds secrets and no passphrase was given; `open`: they are listed; `none`: it holds none. */
  secrets: 'none' | 'locked' | 'open';
  items: RestoreItemView[];
}

/** One item the user takes from the backup, and for a new project its folder on this Mac. */
export interface RestoreTake {
  key: string;
  folder?: string;
}

/** What a restore did. */
export interface RestoreResultView {
  /** The names of what was restored. */
  restored: string[];
  /** What was taken but not restored, and why. */
  failed: { name: string; reason: string }[];
  /** What is left for the user to do by hand. */
  todo: string[];
}

/** The user made a backup. The file is never kept; only what went in it is recorded. */
export interface BoardBackedUp {
  id: EventId;
  type: 'board.backed_up';
  at: IsoTimestamp;
  actor: { kind: 'user' };
  picks: BackupPicks;
}

/** The user restored parts of a backup made at `madeAt`. Secrets are recorded by name only. */
export interface BoardRestored {
  id: EventId;
  type: 'board.restored';
  at: IsoTimestamp;
  actor: { kind: 'user' };
  madeAt: IsoTimestamp;
  restored: string[];
  failed: string[];
}

export type BackupEvent = BoardBackedUp | BoardRestored;
