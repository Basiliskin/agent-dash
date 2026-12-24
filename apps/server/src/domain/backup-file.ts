import type {
  AgentLimitValues,
  BackupFile,
  BackupProject,
  BackupWebhook,
  ProjectIssueSettings,
  ProjectReview,
  ScheduleFields,
  SealedSecrets,
  Strictness,
  TriggerFields,
} from '@agent-board/events';
import { DomainError } from './domain-error.js';

/** The secrets a backup can carry: the webhook secrets the board keeps, by webhook, and the env file, by variable. */
export interface BackupSecrets {
  readonly webhooks: Readonly<Record<string, string>>;
  readonly env: Readonly<Record<string, string>>;
}

/** A name an environment variable can have, such as `CI_HOOK_SECRET`. */
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STRICTNESS: readonly Strictness[] = ['light', 'normal', 'strict'];

/**
 * A backup file as the user picked it, checked part by part. Anything not shaped as this board writes it is refused
 * with where it went wrong, before anything is compared or restored. What each part names (agents, templates,
 * projects) is checked later, by the command that restores it.
 */
export function readBackupFile(json: unknown): BackupFile {
  const file = record(json, 'The file');
  if (file['format'] !== 'agent-board-backup') throw new DomainError('This is not an Agent Board backup');
  if (file['version'] !== 1) throw new DomainError('This backup was made by a newer board; update this one first');
  return {
    format: 'agent-board-backup',
    version: 1,
    madeAt: text(file['madeAt'], 'madeAt'),
    ...optional(file, 'settings', settings),
    ...optional(file, 'projects', (v) => list(v, 'projects', project)),
    ...optional(file, 'schedules', (v) => list(v, 'schedules', schedule)),
    ...optional(file, 'webhooks', (v) => list(v, 'webhooks', webhook)),
    ...optional(file, 'secrets', sealed),
  };
}

/** The secrets once unlocked, checked as the file is. */
export function readSecrets(json: unknown): BackupSecrets {
  const value = record(json, 'The secrets');
  const env = texts(value['env'], 'secrets.env');
  const bad = Object.keys(env).find((name) => !VARIABLE.test(name));
  if (bad !== undefined) throw new DomainError(`secrets.env: ${bad} cannot be a variable's name`);
  return { webhooks: texts(value['webhooks'], 'secrets.webhooks'), env };
}

function settings(value: unknown): NonNullable<BackupFile['settings']> {
  const v = record(value, 'settings');
  const limits = record(v['limits'], 'settings.limits');
  const agents = record(limits['agents'], 'settings.limits.agents');
  return {
    auto: flag(v['auto'], 'settings.auto'),
    limits: {
      defaults: numbers(limits['defaults'], 'settings.limits.defaults'),
      agents: Object.fromEntries(
        Object.entries(agents).map(([name, values]): [string, AgentLimitValues] => [
          name,
          numbers(values, `settings.limits.agents.${name}`),
        ]),
      ),
    },
  };
}

function project(value: unknown, at: string): BackupProject {
  const v = record(value, at);
  return {
    name: text(v['name'], `${at}.name`),
    description: text(v['description'], `${at}.description`),
    folder: text(v['folder'], `${at}.folder`),
    ...optional(v, 'color', (c) => text(c, `${at}.color`)),
    issues: issues(v['issues'], `${at}.issues`),
    toolServers: list(v['toolServers'], `${at}.toolServers`, text),
    toolchains: list(v['toolchains'], `${at}.toolchains`, text),
    buildPerTask: flag(v['buildPerTask'], `${at}.buildPerTask`),
    ...optional(v, 'services', (s) => list(s, `${at}.services`, text)),
    review: review(v['review'], `${at}.review`),
  };
}

function issues(value: unknown, at: string): ProjectIssueSettings {
  const v = record(value, at);
  const jira = (j: unknown) => {
    const site = record(j, `${at}.jira`);
    return { site: text(site['site'], `${at}.jira.site`), key: text(site['key'], `${at}.jira.key`) };
  };
  return { on: flag(v['on'], `${at}.on`), chain: text(v['chain'], `${at}.chain`), ...optional(v, 'jira', jira) };
}

function review(value: unknown, at: string): ProjectReview {
  const v = record(value, at);
  const step = (s: unknown, where: string) => {
    const r = record(s, where);
    const own = (x: unknown) => strictness(x, `${where}.strictness`);
    return { agent: text(r['agent'], `${where}.agent`), ...optional(r, 'strictness', own) };
  };
  return { steps: list(v['steps'], `${at}.steps`, step), strictness: strictness(v['strictness'], `${at}.strictness`) };
}

function schedule(value: unknown, at: string): { name: string; fields: ScheduleFields } {
  const v = record(value, at);
  const fields = record(v['fields'], `${at}.fields`);
  return {
    name: text(v['name'], `${at}.name`),
    fields: { cron: text(fields['cron'], `${at}.fields.cron`), ...card(fields, `${at}.fields`) },
  };
}

function webhook(value: unknown, at: string): BackupWebhook {
  const v = record(value, at);
  const env = (e: unknown) => {
    const name = text(e, `${at}.secretEnv`);
    if (!VARIABLE.test(name)) throw new DomainError(`${at}.secretEnv: ${name} cannot be a variable's name`);
    return name;
  };
  return {
    name: text(v['name'], `${at}.name`),
    ...optional(v, 'secretEnv', env),
    fields: card(record(v['fields'], `${at}.fields`), `${at}.fields`),
  };
}

/** The card a schedule or webhook makes. */
function card(v: Record<string, unknown>, at: string): TriggerFields {
  const work = v['work'];
  if (work !== 'repo' && work !== 'general') throw new DomainError(`${at}.work must be repo or general`);
  const name = (key: string) => optional(v, key, (x) => text(x, `${at}.${key}`));
  return {
    title: text(v['title'], `${at}.title`),
    goal: text(v['goal'], `${at}.goal`),
    work,
    ...name('project'),
    ...name('template'),
    ...name('agent'),
  };
}

function sealed(value: unknown): SealedSecrets {
  const v = record(value, 'secrets');
  if (v['kdf'] !== 'scrypt') throw new DomainError('secrets: only scrypt-locked secrets can be opened');
  const whole = (key: 'n' | 'r' | 'p') => {
    const n = v[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new DomainError(`secrets.${key} must be a count`);
    return n;
  };
  const part = (key: 'salt' | 'iv' | 'tag' | 'data') => text(v[key], `secrets.${key}`);
  const out = { n: whole('n'), r: whole('r'), p: whole('p') };
  if (out.n < 2 || !Number.isInteger(Math.log2(out.n))) {
    throw new DomainError('secrets.n must be a power of two, as scrypt needs');
  }
  return { kdf: 'scrypt', ...out, salt: part('salt'), iv: part('iv'), tag: part('tag'), data: part('data') };
}

function strictness(value: unknown, at: string): Strictness {
  const found = STRICTNESS.find((s) => s === value);
  if (found === undefined) throw new DomainError(`${at} must be light, normal or strict`);
  return found;
}

/** `{ key: value }` when the key is there, `{}` when it is not. */
function optional<K extends string, T>(
  v: Record<string, unknown>,
  key: K,
  read: (value: unknown) => T,
): Partial<Record<K, T>> {
  return v[key] === undefined ? {} : ({ [key]: read(v[key]) } as Partial<Record<K, T>>);
}

function record(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DomainError(`${at} must be an object`);
  }
  return value as Record<string, unknown>;
}

function list<T>(value: unknown, at: string, read: (item: unknown, at: string) => T): T[] {
  if (!Array.isArray(value)) throw new DomainError(`${at} must be a list`);
  return value.map((item: unknown, i) => read(item, `${at}[${String(i)}]`));
}

function text(value: unknown, at: string): string {
  if (typeof value !== 'string') throw new DomainError(`${at} must be text`);
  return value;
}

function flag(value: unknown, at: string): boolean {
  if (typeof value !== 'boolean') throw new DomainError(`${at} must be true or false`);
  return value;
}

/** Limits by name: the command that saves them checks which names and values it takes. */
function numbers(value: unknown, at: string): Record<string, number> {
  const entries = Object.entries(record(value, at));
  for (const [key, n] of entries) {
    if (typeof n !== 'number') throw new DomainError(`${at}.${key} must be a number`);
  }
  return Object.fromEntries(entries) as Record<string, number>;
}

function texts(value: unknown, at: string): Record<string, string> {
  const entries = Object.entries(record(value, at));
  for (const [key, s] of entries) text(s, `${at}.${key}`);
  return Object.fromEntries(entries) as Record<string, string>;
}
