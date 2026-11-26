import type { AgentView, TemplateView } from '@agent-board/events';
import type { ChainPick, ComposedStep } from './chain-composer';

/** A chain template as a tile in the create form: its name, its agents in order, and when to pick it. */
export interface ChainTile {
  readonly value: string;
  readonly name: string;
  readonly agents: readonly string[];
  /** The agents in order, each the card stops after marked `*`, such as "architect* → builder → reviewer". */
  readonly chain: string;
  /** The summary's words after its colon, such as "for work that is already clear"; all of it if it has none. */
  readonly when: string;
  readonly summary: string;
}

/** An agent the create form offers to run alone. */
export interface AgentChoice {
  readonly value: string;
  readonly name: string;
  readonly summary: string;
}

/** The create form's choices: each template as a tile, and each agent alone. */
export function chainChoices(
  templates: readonly TemplateView[],
  agents: readonly Pick<AgentView, 'name' | 'summary'>[],
): { readonly chains: ChainTile[]; readonly agents: AgentChoice[] } {
  return {
    chains: templates.map((t) => ({
      value: `template:${t.name}`,
      name: t.name,
      agents: t.tasks.map((task) => task.agent),
      chain: t.tasks.map((task) => (task.checkpoint !== undefined ? `${task.agent}*` : task.agent)).join(' → '),
      when: t.summary.includes(':') ? t.summary.slice(t.summary.indexOf(':') + 1).trim() : t.summary,
      summary: t.summary,
    })),
    agents: agents.map((a) => ({ value: `agent:${a.name}`, name: a.name, summary: a.summary })),
  };
}

export interface NewCardInput {
  readonly title: string;
  readonly goal: string;
  /** General work has no repo; repo work is the default. */
  readonly work?: 'general';
  /** The project the card belongs to; repo work runs in its folder. */
  readonly projectId?: string;
  readonly template?: string;
  readonly agent?: string;
  /** A chain composed for this card alone. */
  readonly tasks?: readonly ComposedStep[];
  /** Merge the card's pull request by itself once GitHub can and every check passed. */
  readonly autoMerge?: boolean;
}

/**
 * Where a new card works: general work or the project's repo, and its project, if one is picked; and for repo work,
 * whether Auto merge is ticked.
 */
export interface CardPlace {
  readonly general?: boolean;
  readonly projectId?: string;
  readonly autoMerge?: boolean;
}

/**
 * The request for a new card from the form's fields: the chain is a template, an agent, a chain for this card only
 * or nothing, `general` asks for general work, with no repo, and an empty project id means no project. Auto merge
 * goes only with repo work, since general work opens no pull request.
 */
export function newCardInput(title: string, goal: string, chain: ChainPick, place: CardPlace = {}): NewCardInput {
  return {
    title,
    goal,
    ...(place.general ? { work: 'general' as const } : {}),
    ...(place.projectId ? { projectId: place.projectId } : {}),
    ...chain,
    ...(place.autoMerge === true && place.general !== true ? { autoMerge: true } : {}),
  };
}

/** The form's choice between the two kinds of work, with what each means. */
export const WORK_CHOICES = [
  { value: 'repo', label: 'Repo', hint: "Works in the project's repo, on its own branch" },
  { value: 'general', label: 'No repo', hint: 'No repo: files and a report' },
] as const;

/** Repo work with no active project to pick cannot be added; general work needs none. */
export function needsProject(general: boolean, projectCount: number): boolean {
  return !general && projectCount === 0;
}
