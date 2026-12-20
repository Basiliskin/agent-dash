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

/**
 * The colours a project can take: the board works one out from the project's id, and the user can pick another on
 * the Projects page. Each reads on both the light and the dark theme.
 */
export const PROJECT_COLORS: readonly string[] = [
  '#4f46e5',
  '#0d9488',
  '#db2777',
  '#ea580c',
  '#16a34a',
  '#0284c7',
  '#9333ea',
  '#ca8a04',
];

/** The colour the board works out from a project's id: always the same one for the same id. */
export function autoColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 1_000_003;
  // The remainder is always an index of the palette.
  return String(PROJECT_COLORS[hash % PROJECT_COLORS.length]);
}

/** The project's colour: the one the user picked, or else the one worked out from its id. */
export function projectColor(project: Pick<ProjectView, 'id' | 'color'>): string {
  return project.color ?? autoColor(project.id);
}

/** What a colour button on the Projects page says: Auto for the worked-out colour, else the colour itself. */
export function colorChoiceLabel(color: string | undefined): string {
  return color === undefined ? 'Auto: worked out from the project' : `Colour ${color}`;
}

/** A project as a badge shows it: its name and colour. */
export interface ProjectTag {
  readonly name: string;
  readonly color: string;
}

/** Each project's name and colour by its id, for tiles, rows and bars. */
export function projectTags(projects: readonly ProjectView[]): ReadonlyMap<string, ProjectTag> {
  return new Map(projects.map((p) => [p.id, { name: p.name, color: projectColor(p) }]));
}

/** Each project's name and colour by its name in lower case, for files that name their project, such as schedules. */
export function projectTagsByName(projects: readonly ProjectView[]): ReadonlyMap<string, ProjectTag> {
  return new Map(projects.map((p) => [p.name.toLowerCase(), { name: p.name, color: projectColor(p) }]));
}

/** One line of the sidebar's project list: all projects, or one with its colour, and how many cards it has on the Board. */
export interface SidebarProject {
  readonly value: string;
  readonly label: string;
  /** Absent for All projects. */
  readonly color?: string;
  readonly count: number;
}

/**
 * The sidebar's project list: All projects, then each project the board can be filtered to, with its colour and how
 * many of the given cards (those on the Board) it has.
 */
export function sidebarProjects(
  projects: readonly ProjectView[],
  cards: readonly Pick<CardSummaryView, 'projectId'>[],
): SidebarProject[] {
  return [
    { value: ANY_PROJECT, label: 'All projects', count: cards.length },
    ...projects.filter(filtersTo).map((p) => ({
      value: p.id,
      label: filterLabel(p),
      color: projectColor(p),
      count: cards.filter((c) => c.projectId === p.id).length,
    })),
  ];
}

/** The project every page is filtered to, as a badge shows it, or undefined when they show all projects. */
export function pickedProjectTag(projects: readonly ProjectView[], filter: string): ProjectTag | undefined {
  if (filter === ANY_PROJECT) return undefined;
  const project = projects.find((p) => p.id === filter);
  return project ? { name: project.name, color: projectColor(project) } : { name: filter, color: autoColor(filter) };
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

/** The limit field as the Projects page saves it: empty for no limit, else the number typed, which the server checks. */
export function limitToSave(text: string): number | undefined {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : Number(trimmed);
}

/**
 * The check fields as the Projects page saves them: an empty command for no check, else the command with the minutes
 * typed, or the server's 15 when the minutes are empty. The server trims the command and checks the minutes.
 */
export function checkToSave(
  command: string,
  minutes: string,
): { command: string; timeoutMinutes?: number } | undefined {
  if (command.trim() === '') return undefined;
  const timeoutMinutes = limitToSave(minutes);
  return timeoutMinutes === undefined ? { command } : { command, timeoutMinutes };
}
