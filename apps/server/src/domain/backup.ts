import type {
  BackupFile,
  BackupPicks,
  BackupProject,
  BackupWebhook,
  BoardBackedUp,
  BoardRestored,
  IsoTimestamp,
  ProjectId,
  ScheduleFields,
  SealedSecrets,
} from '@agent-board/events';
import { USER, type EventContext } from './card.js';
import { DomainError } from './domain-error.js';
import type { SavedLimits } from './limits.js';

/** The shortest passphrase that may lock a backup's secrets. */
export const MIN_PASSPHRASE = 10;

/** A project on this board: what a backup holds of it, and its id. */
export type BoardProject = FullProject & { readonly id: ProjectId };

/** A project with every part a restore may change, even those an older backup lacks. */
export type FullProject = BackupProject & Required<Pick<BackupProject, 'services'>>;

/** What a backup is made from and compared with: this board's settings. */
export interface BoardSettings {
  readonly auto: boolean;
  readonly limits: SavedLimits;
  /** The active projects. */
  readonly projects: readonly BoardProject[];
  readonly schedules: readonly { readonly name: string; readonly fields: ScheduleFields }[];
  readonly webhooks: readonly BackupWebhook[];
}

/** Refuses a backup with nothing picked, and secrets without a passphrase long enough to lock them. */
export function checkBackupPicks(picks: BackupPicks, passphrase: string | undefined): void {
  if (!Object.values(picks).some(Boolean)) throw new DomainError('Pick at least one part to back up');
  if (picks.secrets && (passphrase ?? '').length < MIN_PASSPHRASE) {
    throw new DomainError(`Secrets need a passphrase of at least ${String(MIN_PASSPHRASE)} characters`);
  }
}

/** The backup file of the parts picked, with the secrets already locked when they were picked. */
export function backupFile(
  board: BoardSettings,
  picks: BackupPicks,
  madeAt: IsoTimestamp,
  secrets?: SealedSecrets,
): BackupFile {
  const limits = { defaults: board.limits.defaults, agents: { ...board.limits.agents } };
  const projects = board.projects.map(
    (project) => Object.fromEntries(Object.entries(project).filter(([key]) => key !== 'id')) as BackupProject,
  );
  return {
    format: 'agent-board-backup',
    version: 1,
    madeAt,
    ...(picks.settings ? { settings: { auto: board.auto, limits } } : {}),
    ...(picks.projects ? { projects } : {}),
    ...(picks.schedules ? { schedules: [...board.schedules] } : {}),
    ...(picks.webhooks ? { webhooks: [...board.webhooks] } : {}),
    ...(picks.secrets && secrets !== undefined ? { secrets } : {}),
  };
}

/** The parts of a project a restore may change on this board's project, from what it is to what the backup holds. */
export type ProjectPart = 'fields' | 'color' | 'issues' | 'toolServers' | 'toolchains' | 'services' | 'review';

/**
 * The backup's project with this board's services when the backup, made before services, has none, so it leaves the
 * ticks here alone.
 */
export function withServices(backup: BackupProject, mine: FullProject): FullProject {
  return { ...backup, services: backup.services ?? mine.services };
}

/** Which parts differ, so a restore records only the changes it makes. */
export function projectParts(mine: BackupProject, backup: BackupProject): ProjectPart[] {
  const parts: [ProjectPart, unknown, unknown][] = [
    ['fields', [mine.name, mine.description], [backup.name, backup.description]],
    ['color', mine.color, backup.color],
    ['issues', mine.issues, backup.issues],
    ['toolServers', mine.toolServers, backup.toolServers],
    ['toolchains', [mine.toolchains, mine.buildPerTask], [backup.toolchains, backup.buildPerTask]],
    ['services', mine.services, backup.services],
    ['review', mine.review, backup.review],
  ];
  return parts.filter(([, a, b]) => !sameJson(a, b)).map(([part]) => part);
}

/**
 * The folders to look in for a project's folder: its old path, then one with the same name beside each of this
 * board's own project folders.
 */
export function folderCandidates(was: string, hereFolders: readonly string[]): string[] {
  const name = lastPart(was);
  const beside = hereFolders.map((folder) => `${folder.slice(0, folder.length - lastPart(folder).length)}${name}`);
  return [...new Set([was, ...beside])];
}

/** The event for a backup made. */
export function boardBackedUp(picks: BackupPicks, ctx: EventContext): BoardBackedUp {
  return { id: ctx.nextId(), type: 'board.backed_up', at: ctx.at, actor: USER, picks };
}

/** The event for a restore: what came back, and what did not. Secrets by name only. */
export function boardRestored(
  madeAt: IsoTimestamp,
  restored: readonly string[],
  failed: readonly string[],
  ctx: EventContext,
): BoardRestored {
  const lists = { restored: [...restored], failed: [...failed] };
  return { id: ctx.nextId(), type: 'board.restored', at: ctx.at, actor: USER, madeAt, ...lists };
}

/** Equal as JSON, whatever order the keys are in. */
export function sameJson(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

function lastPart(path: string): string {
  return path.replace(/\/+$/, '').replace(/^.*\//, '');
}
