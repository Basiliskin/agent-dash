import type { ProjectSettingsProposal } from '@agent-board/events';
import type { Card, EventContext, Task } from './card.js';
import {
  setProjectReview,
  setProjectServices,
  setProjectToolchains,
  type Project,
  type ProjectChange,
} from './project.js';
import { checkReviewSteps, isStrictness } from './review-steps.js';

/** One line of a "Project settings" section: "- Toolchains: rust, uv", "**Review steps:** reviewer". */
const SETTING =
  /^\s*(?:[-*]\s+)?(?:\*\*)?\s*(toolchains|services|review steps|strictness)\s*:?\s*(?:\*\*)?\s*:?\s*(.*?)\s*$/i;

/**
 * The project settings a "Project settings" section proposes, or none when it names none. A list may say "none";
 * a strictness that is not light, normal or strict is left out, and so are the services when no line names them.
 */
export function readProjectSettings(body: string): ProjectSettingsProposal | undefined {
  const values = new Map<string, string>();
  for (const line of body.split('\n')) {
    const setting = SETTING.exec(line);
    if (setting) values.set(String(setting[1]).toLowerCase(), String(setting[2]));
  }
  if (values.size === 0) return undefined;
  const strictness = values.get('strictness')?.replaceAll('`', '').toLowerCase();
  const services = values.get('services');
  return {
    toolchains: names(values.get('toolchains')),
    ...(services === undefined ? {} : { services: names(services) }),
    reviewSteps: names(values.get('review steps')),
    ...(isStrictness(strictness) ? { strictness } : {}),
  };
}

/** The names in a comma-separated list, without backticks or remarks in brackets; none for "none" or nothing. */
function names(list: string | undefined): string[] {
  const all = (list ?? '')
    .replaceAll(/\([^)]*\)?/g, '')
    .split(',')
    .map((name) => name.replaceAll('`', '').trim());
  return all.filter((name) => name !== '' && name.toLowerCase() !== 'none');
}

/**
 * The settings approving the card applies to its project: those its last finished task proposed, on a repo card
 * that sets up its project. None on any other card, so no other card can change a project's settings.
 */
export function settingsToApply(card: Card): ProjectSettingsProposal | undefined {
  if (!card.setsUpProject || card.projectId === undefined) return undefined;
  const last = card.tasks.at(-1);
  return last?.status === 'done' ? last.handoffNote?.settings : undefined;
}

/** Whether the task is told how to propose its project's settings: the last task of a card that sets up its project. */
export function proposesSettings(card: Card, task: Task): boolean {
  return card.setsUpProject === true && card.tasks.at(-1)?.id === task.id;
}

/** What a setup card's last task may pick from: the toolchains, services and review agents the board has now. */
export interface SettingsChoices {
  readonly toolchains: readonly string[];
  readonly services: readonly string[];
  readonly reviewers: readonly string[];
}

/** What a setup card may set now: every toolchain and service there is, and every agent that can be a review step. */
export function settingsChoices(
  agents: readonly { readonly name: string; readonly reviews?: boolean }[],
  toolchains: readonly string[],
  services: readonly string[],
): SettingsChoices {
  const reviewers = agents.filter((a) => a.reviews === true).map((a) => a.name);
  return { toolchains: [...toolchains], services: [...services], reviewers };
}

/** How the last task of a setup card proposes its project's settings. */
export function settingsInstructions({ toolchains, services, reviewers }: SettingsChoices): string[] {
  const list = (all: readonly string[]): string => (all.length === 0 ? 'none yet' : all.join(', '));
  return [
    '## Proposing the project’s settings',
    '',
    'This card sets up its project for the board. After your handoff note, add a `## Project settings` section with',
    'these four lines, picked for this repo from what the tasks before you found. They apply only when the user',
    'approves the card. Write names only: say anything about them, such as a toolchain the board lacks, in your note.',
    '',
    '- Toolchains: the toolchains its builds and tests need, comma-separated, or none. Known: ' + list(toolchains),
    '- Services: the database servers its app and tests need, comma-separated, or none, read from the repo: such as',
    '  `DB_CONNECTION` in `.env.example`, the connections in `config/database.php`, and `REDIS_*` keys. Known: ' +
      list(services),
    '- Review steps: the review agents every new card should get after its work, in order, or none. Known: ' +
      list(reviewers),
    '- Strictness: light, normal or strict: strict for an app holding personal data or money, light for a small script.',
  ];
}

/**
 * The project changes a setup card's approved settings make: its toolchains, keeping its build folder choice, its
 * services, then its review steps and strictness, keeping the strictness when none was proposed. A part already so,
 * or services not proposed, makes no change. Refuses a toolchain, service or review agent the board does not have
 * now, before anything is recorded.
 */
export function applySettings(
  project: Project,
  settings: ProjectSettingsProposal,
  choices: SettingsChoices,
  ctx: EventContext,
): ProjectChange[] {
  const same = [...new Set(settings.toolchains)].sort().join('\n') === [...project.toolchains].sort().join('\n');
  const input = { toolchains: settings.toolchains, buildPerTask: project.buildPerTask };
  const toolchains = same ? [] : [setProjectToolchains(project, input, choices.toolchains, ctx)];
  const services = serviceChanges(toolchains[0]?.project ?? project, settings.services, choices.services, ctx);
  const before = [...toolchains, ...services];
  const current = before.at(-1)?.project ?? project;
  const reviewers = new Set(choices.reviewers);
  const strictness = settings.strictness ?? current.review.strictness;
  const steps = checkReviewSteps(
    settings.reviewSteps.map((agent) => ({ agent })),
    strictness,
    reviewers,
  );
  if (JSON.stringify({ steps, strictness }) === JSON.stringify(current.review)) return before;
  return [...before, setProjectReview(current, { steps, strictness }, reviewers, ctx)];
}

/** Ticking the proposed services: none when none were proposed or they are already so. */
function serviceChanges(
  project: Project,
  proposed: readonly string[] | undefined,
  known: readonly string[],
  ctx: EventContext,
): ProjectChange[] {
  if (proposed === undefined) return [];
  const same = [...new Set(proposed)].sort().join('\n') === [...project.services].sort().join('\n');
  return same ? [] : [setProjectServices(project, proposed, known, ctx)];
}
