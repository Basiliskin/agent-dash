import type { RoutineDraft, RoutineView } from '@agent-board/events';

/** A routine's draft or file, as the Routines page's fields hold it. */
export interface RoutineForm {
  /** Its file's name; fixed once the file exists. */
  readonly name: string;
  readonly title: string;
  readonly cron: string;
  readonly instructions: string;
  readonly model: string;
  /** US dollars, as typed. */
  readonly costLimit: string;
}

/** What the server takes to save the routine's file. */
export interface RoutineBody {
  readonly name?: string;
  readonly title: string;
  readonly cron: string;
  readonly instructions: string;
  readonly model?: string;
  readonly costLimitUsd?: number;
}

/** The form for the routine writer's draft. */
export function draftForm({ costLimitUsd, ...draft }: RoutineDraft): RoutineForm {
  return { ...draft, costLimit: String(costLimitUsd) };
}

/** The form for changing a routine's file; nothing for a file that cannot be read. */
export function routineForm({ name, settings }: RoutineView): RoutineForm | undefined {
  return settings && draftForm({ name, ...settings });
}

/**
 * The request for the form's file; `created` names the new file, which a change cannot rename. An empty model or cost
 * limit is left to the server's default, and a limit that is no number is sent on for the server to refuse.
 */
export function routineBody(form: RoutineForm, created: boolean): RoutineBody {
  const { name, title, cron, instructions } = form;
  const model = form.model.trim();
  const costLimit = form.costLimit.trim();
  return {
    ...(created ? { name: name.trim() } : {}),
    ...{ title, cron, instructions },
    ...(model === '' ? {} : { model }),
    ...(costLimit === '' ? {} : { costLimitUsd: Number(costLimit) }),
  };
}

/** Whether the form changed since the trial briefing was made from `tried`. */
export function changedSinceTrial(form: RoutineForm, tried: RoutineForm): boolean {
  return JSON.stringify(routineBody(form, true)) !== JSON.stringify(routineBody(tried, true));
}
