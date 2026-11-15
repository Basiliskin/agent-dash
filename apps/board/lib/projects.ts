import type { CardSummaryView, ProjectView } from '@agent-board/events';

/** The value of "All projects" in the board's filter, and of "No project" for general work. */
export const ANY_PROJECT = '';

/** The Projects page's pane for making a new project. */
export const NEW_PROJECT = 'new';

export interface ProjectChoice {
  readonly value: string;
  readonly label: string;
}

const active = (projects: readonly ProjectView[]) => projects.filter((p) => !p.archived);

/** The projects a new card can go to: active ones, and for general work "No project" first. */
export function projectChoices(projects: readonly ProjectView[], general: boolean): ProjectChoice[] {
  const choices = active(projects).map((p) => ({ value: p.id, label: p.name }));
  return general ? [{ value: ANY_PROJECT, label: 'No project' }, ...choices] : choices;
}

/** The project a new card starts in: the one the board is filtered to, if a card can go there, else the first. */
export function defaultProjectId(projects: readonly ProjectView[], filtered: string): string {
  const open = active(projects);
  return (open.find((p) => p.id === filtered) ?? open[0])?.id ?? ANY_PROJECT;
}

/** The picked project when it is still a choice, else the first choice. */
export function pickedProject(choices: readonly ProjectChoice[], picked: string): string {
  return choices.some((c) => c.value === picked) ? picked : (choices[0]?.value ?? ANY_PROJECT);
}

/** Whether the board's project filter keeps the card. */
export function keepsProject(card: Pick<CardSummaryView, 'projectId'>, filter: string): boolean {
  return filter === ANY_PROJECT || card.projectId === filter;
}

/** The board can be filtered to every active project and each archived one that still has cards. */
export function filtersTo(project: ProjectView): boolean {
  return !project.archived || project.cards > 0;
}

/** A project's name in the board's filter, saying when it is archived. */
export function filterLabel(project: ProjectView): string {
  return project.archived ? `${project.name} (archived)` : project.name;
}

/** The board's project filter: all projects, then each project it can be filtered to. */
export function projectFilterChoices(projects: readonly ProjectView[]): ProjectChoice[] {
  return [
    { value: ANY_PROJECT, label: 'All projects' },
    ...projects.filter(filtersTo).map((p) => ({ value: p.id, label: filterLabel(p) })),
  ];
}

/** The name of the project the board is filtered to, or undefined when it shows all projects. */
export function pickedProjectName(projects: readonly ProjectView[], filter: string): string | undefined {
  if (filter === ANY_PROJECT) return undefined;
  return projects.find((p) => p.id === filter)?.name ?? filter;
}

/** Each project's name by its id, for tiles. */
export function projectNames(projects: readonly ProjectView[]): ReadonlyMap<string, string> {
  return new Map(projects.map((p) => [p.id, p.name]));
}

/** How many cards a project has, in a few words. */
export function projectLine(project: ProjectView): string {
  const cards =
    project.cards === 0
      ? 'no cards yet'
      : `${String(project.cards)} ${project.cards === 1 ? 'card' : 'cards'}, ${String(project.openCards)} open`;
  return project.archived ? `archived · ${cards}` : cards;
}

/** The pane the Projects page opens on: the first project, or the form for a new one when there are none. */
export function initialProjectPane(projects: readonly ProjectView[]): string {
  return projects[0]?.id ?? NEW_PROJECT;
}

/** The Projects page's header line. */
export function projectsHeadline(projects: readonly ProjectView[]): string {
  const archived = projects.filter((p) => p.archived).length;
  const count = `${String(projects.length)} ${projects.length === 1 ? 'project' : 'projects'}`;
  return archived === 0 ? count : `${count} · ${String(archived)} archived`;
}
