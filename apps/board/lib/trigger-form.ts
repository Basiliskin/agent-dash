import type { ScheduleView, WebhookView } from '@agent-board/events';
import { cronWords } from './cron-words';

/** The Schedules page's form for a schedule or webhook, as its fields hold it. */
export interface TriggerForm {
  readonly kind: 'schedule' | 'webhook';
  /** Its file's name; fixed once the file exists. */
  readonly name: string;
  /** A schedule's cron time; unused for a webhook. */
  readonly cron: string;
  readonly title: string;
  readonly goal: string;
  readonly general: boolean;
  /** A project's name, or empty for the board's own repo. */
  readonly project: string;
  /** `template:<name>`, `agent:<name>`, or empty for builder alone. */
  readonly choice: string;
}

/** What the server takes to save the form's file. */
export interface TriggerBody {
  readonly name?: string;
  readonly cron?: string;
  readonly title: string;
  readonly goal: string;
  readonly work: 'repo' | 'general';
  readonly project?: string;
  readonly template?: string;
  readonly agent?: string;
}

/** A blank form for a new schedule (Mondays at 9 to start from) or webhook, with the build template. */
export function newTriggerForm(kind: TriggerForm['kind']): TriggerForm {
  const cron = kind === 'schedule' ? '0 9 * * 1' : '';
  return { kind, name: '', cron, title: '', goal: '', general: false, project: '', choice: 'template:build' };
}

/** The form for changing a schedule's or webhook's file, from what the server read of it. */
export function triggerForm(view: ScheduleView | WebhookView): TriggerForm {
  const choice = view.template ? `template:${view.template}` : view.agent ? `agent:${view.agent}` : '';
  return {
    kind: 'cron' in view ? 'schedule' : 'webhook',
    name: view.name,
    cron: 'cron' in view ? view.cron : '',
    title: view.title,
    goal: view.goal,
    general: view.work === 'general',
    project: view.project ?? '',
    choice,
  };
}

/** The request for the form's file; `created` names the new file, which an edit cannot rename. */
export function triggerBody(form: TriggerForm, created: boolean): TriggerBody {
  const pick = form.choice.startsWith('template:')
    ? { template: form.choice.slice('template:'.length) }
    : form.choice.startsWith('agent:')
      ? { agent: form.choice.slice('agent:'.length) }
      : {};
  return {
    ...(created ? { name: form.name.trim() } : {}),
    ...(form.kind === 'schedule' ? { cron: form.cron } : {}),
    title: form.title,
    goal: form.goal,
    work: form.general ? 'general' : 'repo',
    ...(form.project === '' ? {} : { project: form.project }),
    ...pick,
  };
}

/** A name its file can have: lowercase letters, digits and dashes, starting with a letter. */
export function nameProblem(name: string): string | undefined {
  return /^[a-z][a-z0-9-]*$/.test(name.trim())
    ? undefined
    : 'Lowercase letters, digits and dashes, starting with a letter';
}

/** The cron time in words as the user types it, or how to write one. */
export function cronHint(cron: string): string {
  const words = cronWords(cron);
  if (words !== undefined) return words;
  return cron.trim().split(/\s+/).length === 5
    ? 'The server checks this time when you save'
    : 'Five fields: minute hour day month weekday, in the server’s time zone';
}
