import type {
  BackupPicks,
  FolderStatus,
  RestoreGroup,
  RestoreItemView,
  RestorePreviewView,
  RestoreTake,
} from '@agent-board/events';

/** A part the user can tick to go in a backup, with what it holds. */
export interface BackupPart {
  readonly key: keyof BackupPicks;
  readonly label: string;
  readonly hint: string;
}

/** The parts of a backup, in the order the page lists them. */
export const BACKUP_PARTS: readonly BackupPart[] = [
  { key: 'settings', label: 'Auto and limits', hint: 'the Auto switch, the default limits and each agent’s' },
  {
    key: 'projects',
    label: 'Projects',
    hint: 'colour, toolchains, services, tool servers, review steps and issue tracker',
  },
  { key: 'schedules', label: 'Schedules', hint: 'the files in schedules/' },
  { key: 'webhooks', label: 'Webhooks', hint: 'the files in webhooks/' },
  {
    key: 'secrets',
    label: 'Secrets, locked with a passphrase',
    hint: 'the webhook secrets the board keeps and the env file (password hash, tokens); only on this Mac',
  },
];

/** What a new backup holds: everything but the secrets. */
export const DEFAULT_PICKS: BackupPicks = {
  settings: true,
  projects: true,
  schedules: true,
  webhooks: true,
  secrets: false,
};

/** Why Download backup cannot be pressed yet; the server checks the passphrase's length. */
export function backupBlocked(picks: BackupPicks, passphrase: string): string | undefined {
  if (!Object.values(picks).some(Boolean)) return 'Pick at least one part';
  if (picks.secrets && passphrase === '') return 'Type a passphrase to lock the secrets';
  return undefined;
}

/** The name the file downloads as, by the day it was made. */
export function backupFileName(madeAt: string): string {
  return `agent-board-backup-${madeAt.slice(0, 10)}.json`;
}

/** The backup file's text as JSON, or why it is not. */
export function readBackupText(text: string): { file: unknown } | { error: string } {
  try {
    return { file: JSON.parse(text) as unknown };
  } catch {
    return { error: 'This file is not a backup: it is not JSON.' };
  }
}

/** What the user chose for each item: take it or not, and for a new project the folder it is in here. */
export type RestoreDraft = Readonly<Record<string, { readonly take: boolean; readonly folder: string }>>;

/** The choices the server suggests: take what is new or differs, keep this Mac's secrets, a found folder filled in. */
export function restoreDraft(preview: RestorePreviewView): RestoreDraft {
  return Object.fromEntries(
    preview.items.map((item) => [item.key, { take: item.take, folder: item.folder?.path ?? '' }]),
  );
}

/** The items to restore, as the server takes them. */
export function restoreTakes(preview: RestorePreviewView, draft: RestoreDraft): RestoreTake[] {
  return preview.items.flatMap((item) => {
    const choice = draft[item.key];
    if (choice?.take !== true || item.kind === 'same') return [];
    return [item.folder ? { key: item.key, folder: choice.folder.trim() } : { key: item.key }];
  });
}

/** How the row lets the user choose: nothing to do, add it or not, or keep one of two. */
export function restoreChoice(item: RestoreItemView): 'same' | 'add' | 'pick' {
  return item.kind === 'same' ? 'same' : item.kind === 'new' ? 'add' : 'pick';
}

const GROUPS: readonly [RestoreGroup, string][] = [
  ['settings', 'Auto and limits'],
  ['projects', 'Projects'],
  ['schedules', 'Schedules'],
  ['webhooks', 'Webhooks'],
  ['secrets', 'Secrets'],
];

/** The items under their headings, in the page's order, leaving out empty groups. */
export function restoreGroups(items: readonly RestoreItemView[]): { heading: string; items: RestoreItemView[] }[] {
  return GROUPS.map(([group, heading]) => ({ heading, items: items.filter((item) => item.group === group) })).filter(
    (g) => g.items.length > 0,
  );
}

/** What a project's folder chip says, and its colour. */
export function folderChip(status: FolderStatus): { text: string; tone: string } {
  if (status === 'found') return { text: 'folder found', tone: 'tone-ok' };
  if (status === 'moved') return { text: 'found by its name', tone: 'tone-info' };
  return { text: 'not on this Mac', tone: 'tone-warn' };
}
