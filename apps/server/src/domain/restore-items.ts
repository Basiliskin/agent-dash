import type {
  BackupFile,
  BackupProject,
  BackupWebhook,
  DefaultLimitValues,
  FolderStatus,
  RestoreItemView,
  ScheduleFields,
  TriggerFields,
} from '@agent-board/events';
import type { BackupSecrets } from './backup-file.js';
import { sameJson, withServices, type BoardProject, type BoardSettings } from './backup.js';

/** The backup's secrets and this board's, when the backup's were unlocked. */
export interface SecretsToCompare {
  readonly backup: BackupSecrets;
  readonly here: BackupSecrets;
}

/** Where each folder a backup's new project had is on this Mac, by the folder it had. */
export type FolderFinds = ReadonlyMap<string, { readonly status: FolderStatus; readonly path: string }>;

type ItemBase = Omit<RestoreItemView, 'kind' | 'take'>;

/**
 * Each thing the backup holds, compared with this board by name, with what a restore does unless the user says
 * otherwise: add what this board lacks, and take the backup's where they differ, except a secret, which keeps this
 * Mac's, and a new project whose folder is not here. Nothing on this board is ever deleted. Folders are not compared:
 * each Mac keeps its own.
 */
export function restoreItems(
  file: BackupFile,
  here: BoardSettings,
  secrets: SecretsToCompare | undefined,
  folders: FolderFinds,
): RestoreItemView[] {
  return [
    ...settingsItems(file, here),
    ...(file.projects ?? []).map((project) => projectItem(project, here, folders)),
    ...(file.schedules ?? []).map((schedule) => {
      const mine = here.schedules.find((s) => s.name === schedule.name);
      const texts = { backup: scheduleText(schedule.fields), ...(mine && { here: scheduleText(mine.fields) }) };
      return item(
        { key: `schedule:${schedule.name}`, group: 'schedules', name: schedule.name, ...texts },
        schedule.fields,
        mine?.fields,
      );
    }),
    ...(file.webhooks ?? []).map((webhook) => {
      const mine = here.webhooks.find((w) => w.name === webhook.name);
      const texts = { backup: webhookText(webhook), ...(mine && { here: webhookText(mine) }) };
      return item({ key: `webhook:${webhook.name}`, group: 'webhooks', name: webhook.name, ...texts }, webhook, mine);
    }),
    ...(secrets ? secretItems(secrets) : []),
  ];
}

/** The project's key in a preview: its name, in any case. */
export function projectKey(name: string): string {
  return `project:${name.toLowerCase()}`;
}

/** This board's project by that name, in any case. */
export function hereProject(here: BoardSettings, name: string): BoardProject | undefined {
  return here.projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
}

function item(base: ItemBase, backup: unknown, mine: unknown): RestoreItemView {
  const kind = mine === undefined ? 'new' : sameJson(backup, mine) ? 'same' : 'differs';
  const keep = kind === 'same' || (kind === 'differs' && base.group === 'secrets');
  return { ...base, kind, take: !keep && base.folder?.status !== 'missing' };
}

function settingsItems(file: BackupFile, here: BoardSettings): RestoreItemView[] {
  if (!file.settings) return [];
  const { auto, limits } = file.settings;
  const mine = here.limits;
  const limit = (key: string, name: string, backup: DefaultLimitValues, set: DefaultLimitValues) =>
    item({ key, group: 'settings', name, backup: limitsText(backup), here: limitsText(set) }, backup, set);
  return [
    item(
      { key: 'auto', group: 'settings', name: 'Auto', backup: onOff(auto), here: onOff(here.auto) },
      auto,
      here.auto,
    ),
    limit('limits:defaults', 'Default limits', limits.defaults, mine.defaults),
    ...Object.entries(limits.agents).map(([agent, values]) =>
      limit(`limits:agent:${agent}`, `${agent}’s limits`, values, mine.agents[agent] ?? {}),
    ),
  ];
}

function projectItem(project: BackupProject, here: BoardSettings, folders: FolderFinds): RestoreItemView {
  const mine = hereProject(here, project.name);
  const base = {
    key: projectKey(project.name),
    group: 'projects',
    name: project.name,
    backup: projectText(project),
  } as const;
  if (mine) return item({ ...base, here: projectText(mine) }, compared(withServices(project, mine)), compared(mine));
  const found = folders.get(project.folder) ?? { status: 'missing' as const, path: '' };
  return item({ ...base, folder: { ...found, was: project.folder } }, project, undefined);
}

function secretItems(secrets: SecretsToCompare): RestoreItemView[] {
  const secret = (key: string, name: string, backup: string, mine: string | undefined) =>
    item({ key, group: 'secrets', name, backup: 'set', ...(mine !== undefined && { here: 'set' }) }, backup, mine);
  return [
    ...Object.entries(secrets.backup.env).map(([name, value]) =>
      secret(`env:${name}`, name, value, secrets.here.env[name]),
    ),
    ...Object.entries(secrets.backup.webhooks).map(([name, value]) =>
      secret(`webhook-secret:${name}`, `${name}’s webhook secret`, value, secrets.here.webhooks[name]),
    ),
  ];
}

/** A project as compared: everything but its folder and id, and its name in any case. */
function compared(project: BackupProject): unknown {
  return { ...project, folder: undefined, id: undefined, name: project.name.toLowerCase() };
}

function onOff(on: boolean): string {
  return on ? 'on' : 'off';
}

const LIMIT_WORDS: Record<string, (n: number) => string> = {
  maxTurns: (n) => `${String(n)} turns`,
  timeLimitMinutes: (n) => `${String(n)} min`,
  taskCostUsd: (n) => `task $${String(n)}`,
  cardCostUsd: (n) => `card $${String(n)}`,
};

function limitsText(values: DefaultLimitValues): string {
  const entries = Object.entries(values) as [string, number][];
  const words = entries.map(([key, n]) => LIMIT_WORDS[key]?.(n) ?? `${key} ${String(n)}`);
  return words.length === 0 ? 'nothing set' : words.join(', ');
}

function projectText(project: BackupProject): string {
  const { review, issues } = project;
  const steps = review.steps.length === 0 ? 'no review steps' : `${review.steps.map((s) => s.agent).join(', ')} review`;
  const tracker = !issues.on ? 'issues off' : issues.jira ? `Jira ${issues.jira.key}` : 'GitHub issues';
  const tools = project.toolchains.length === 0 ? 'no toolchain' : project.toolchains.join(', ');
  // An older backup says nothing of services, so neither does its line.
  const services = project.services === undefined ? [] : [project.services.join(', ') || 'no services'];
  return [tools, ...services, steps, review.strictness, tracker].join(' · ');
}

function chainText(fields: TriggerFields): string {
  const chain = fields.template ?? fields.agent ?? 'builder';
  return fields.project === undefined ? chain : `${chain} · ${fields.project}`;
}

function scheduleText(fields: ScheduleFields): string {
  return `${fields.cron} · ${chainText(fields)}`;
}

function webhookText(webhook: BackupWebhook): string {
  const secret = webhook.secretEnv === undefined ? 'board-kept secret' : `secret from ${webhook.secretEnv}`;
  return `${chainText(webhook.fields)} · ${secret}`;
}
