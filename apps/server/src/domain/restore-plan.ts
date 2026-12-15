import type {
  AgentLimitValues,
  BackupFile,
  BackupProject,
  BackupWebhook,
  DefaultLimitValues,
  ProjectId,
  RestoreItemView,
  RestoreTake,
  ScheduleFields,
} from '@agent-board/events';
import type { BackupSecrets } from './backup-file.js';
import type { BoardSettings } from './backup.js';
import { hereProject, projectKey } from './restore-items.js';

/** One change a restore makes, in the order it makes them. */
export type RestoreStep =
  | { readonly kind: 'auto'; readonly name: string; readonly on: boolean }
  | { readonly kind: 'default-limits'; readonly name: string; readonly values: DefaultLimitValues }
  | { readonly kind: 'agent-limits'; readonly name: string; readonly agent: string; readonly values: AgentLimitValues }
  | {
      readonly kind: 'project';
      readonly name: string;
      readonly project: BackupProject;
      /** This board's project by that name, changed in place; absent to make one in `folder`. */
      readonly hereId?: ProjectId;
      readonly folder: string;
    }
  | { readonly kind: 'schedule'; readonly name: string; readonly fields: ScheduleFields; readonly created: boolean }
  | {
      readonly kind: 'webhook';
      readonly name: string;
      readonly webhook: BackupWebhook;
      readonly created: boolean;
      /** The board makes the webhook a new secret: it is new here, or its secret was in a variable and now is not. */
      readonly newSecret: boolean;
    }
  | { readonly kind: 'env'; readonly name: string; readonly values: Readonly<Record<string, string>> }
  | { readonly kind: 'webhook-secret'; readonly name: string; readonly webhook: string; readonly secret: string };

/** The restore of what the user took: the steps to make, and what cannot be restored, with why. */
export interface RestorePlan {
  readonly steps: readonly RestoreStep[];
  readonly refused: readonly { readonly name: string; readonly reason: string }[];
}

/** What a restore is planned from: the file, this board, the backup's secrets once unlocked, and the preview. */
export interface RestoreInput {
  readonly file: BackupFile;
  readonly here: BoardSettings;
  readonly secrets?: BackupSecrets;
  readonly items: readonly RestoreItemView[];
}

/** One taken item, with what its key names after the group, and the folder the user gave. */
interface Taken {
  readonly item: RestoreItemView;
  readonly name: string;
  readonly folder: string;
}

/** A step, or why there is none; `undefined` when the item joins the env file's single step. */
type StepOrWhy = RestoreStep | string | undefined;

/**
 * The steps that restore what the user took from the backup: settings, projects, schedules and webhooks (which may
 * name a project), the env file, then webhook secrets. Only items that are new or differ are restored; a new project
 * needs a folder on this Mac, and a webhook secret needs its webhook on this board, with its secret kept by the board.
 */
export function restorePlan(input: RestoreInput, takes: readonly RestoreTake[]): RestorePlan {
  const refused = takes
    .filter((take) => !input.items.some((item) => item.key === take.key))
    .map((take) => ({ name: take.key, reason: 'the backup holds no such thing' }));
  const taken = input.items.flatMap((item) => {
    const take = takes.find((t) => t.key === item.key);
    return take && item.kind !== 'same' ? [{ item, folder: take.folder?.trim() ?? '' }] : [];
  });
  const steps: RestoreStep[] = [];
  const env: Record<string, string> = {};
  const gathered = { env, keys: new Set(taken.map(({ item }) => item.key)) };
  for (const { item, folder } of taken) {
    const group = item.key.replace(/:.*$/s, '');
    const make = STEPS[group] ?? unknownItem;
    const step = make(input, { item, name: item.key.slice(group.length + 1), folder }, gathered);
    if (typeof step === 'string') refused.push({ name: item.name, reason: step });
    else if (step) steps.push(step);
  }
  const envStep: RestoreStep[] =
    Object.keys(env).length > 0
      ? [{ kind: 'env', name: `the env file (${Object.keys(env).join(', ')})`, values: env }]
      : [];
  const late = steps.filter((s) => s.kind === 'webhook-secret');
  return { steps: [...steps.filter((s) => s.kind !== 'webhook-secret'), ...envStep, ...late], refused };
}

/** What the user must still do by hand after a restore, from the steps that were made. */
export function restoreTodo(file: BackupFile, done: readonly RestoreStep[]): string[] {
  const secretFor = new Set(done.flatMap((s) => (s.kind === 'webhook-secret' ? [s.webhook] : [])));
  const todo = done.flatMap((step) =>
    step.kind === 'webhook' && step.newSecret && !secretFor.has(step.name)
      ? [`Give the sender of the ${step.name} webhook its new secret, shown on the Schedules page.`]
      : [],
  );
  if (done.some((s) => s.kind === 'env')) todo.push('Restart the board, so it reads the restored env file.');
  else if (file.secrets === undefined) {
    todo.push('This backup holds no secrets: copy the env file from the other Mac yourself, if it has one.');
  }
  return todo;
}

/** What the steps share: the env file's values gathered so far, and the keys of every item taken. */
interface Gathered {
  readonly env: Record<string, string>;
  readonly keys: ReadonlySet<string>;
}

const STEPS: Record<string, (input: RestoreInput, taken: Taken, gathered: Gathered) => StepOrWhy> = {
  auto: ({ file }, { item }) => file.settings && { kind: 'auto', name: item.name, on: file.settings.auto },
  limits: ({ file }, { item, name }) => {
    const limits = file.settings?.limits;
    if (limits === undefined) return undefined;
    if (name === 'defaults') return { kind: 'default-limits', name: item.name, values: limits.defaults };
    const agent = name.slice('agent:'.length);
    return { kind: 'agent-limits', name: item.name, agent, values: limits.agents[agent] ?? {} };
  },
  project: projectStep,
  schedule: ({ file, here }, { name }) => {
    const schedule = file.schedules?.find((s) => s.name === name);
    const created = !here.schedules.some((s) => s.name === name);
    return schedule && { kind: 'schedule', name, fields: schedule.fields, created };
  },
  webhook: ({ file, here }, { name }) => {
    const webhook = file.webhooks?.find((w) => w.name === name);
    const mine = here.webhooks.find((w) => w.name === name);
    const newSecret = webhook?.secretEnv === undefined && (mine === undefined || mine.secretEnv !== undefined);
    return webhook && { kind: 'webhook', name, webhook, created: mine === undefined, newSecret };
  },
  env: ({ secrets }, { name }, { env }) => {
    const value = secrets?.env[name];
    if (value === undefined) return 'the backup’s secrets are locked';
    env[name] = value;
    return undefined;
  },
  'webhook-secret': webhookSecretStep,
};

function unknownItem(): StepOrWhy {
  return 'the backup holds no such thing';
}

function projectStep({ file, here }: RestoreInput, { item, folder }: Taken): StepOrWhy {
  const project = file.projects?.find((p) => projectKey(p.name) === item.key);
  if (project === undefined) return undefined;
  const mine = hereProject(here, project.name);
  if (mine) return { kind: 'project', name: item.name, project, hereId: mine.id, folder: mine.folder };
  if (folder === '') return 'its folder is not on this Mac: clone it, then give its folder';
  return { kind: 'project', name: item.name, project, folder };
}

/** A webhook secret goes back only to a webhook whose secret this board keeps, once the restore is done. */
function webhookSecretStep(
  { file, here, secrets }: RestoreInput,
  { item, name }: Taken,
  { keys }: Gathered,
): StepOrWhy {
  const secret = secrets?.webhooks[name];
  if (secret === undefined) return 'the backup’s secrets are locked';
  const mine = here.webhooks.find((w) => w.name === name);
  const theirs = keys.has(`webhook:${name}`) ? file.webhooks?.find((w) => w.name === name) : undefined;
  if (mine === undefined && theirs === undefined) return 'its webhook is not on this board: restore the webhook too';
  // The backup's webhook, when it is restored too, decides where the secret is kept.
  const env = theirs ? theirs.secretEnv : mine?.secretEnv;
  if (env !== undefined) return `its webhook takes its secret from ${env}`;
  return { kind: 'webhook-secret', name: item.name, webhook: name, secret };
}
