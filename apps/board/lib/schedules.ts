import type {
  IssueSyncView,
  JiraProject,
  MadeCardView,
  ProjectIssueSettings,
  ScheduleView,
  WebhookView,
} from '@agent-board/events';
import { cronWords } from './cron-words';
import { triggerForm, type TriggerForm } from './trigger-form';

/** Three-letter names, read by index: weekday 0 is Sunday, month 0 is January. */
const WEEKDAYS = 'SunMonTueWedThuFriSat';
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';

/** A time in the viewer's own clock, like "Mon 16 Nov, 09:00". */
export function formatRunTime(iso: string): string {
  const at = new Date(iso);
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return `${short(WEEKDAYS, at.getDay())} ${String(at.getDate())} ${short(MONTHS, at.getMonth())}, ${time}`;
}

function short(names: string, index: number): string {
  return names.slice(index * 3, index * 3 + 3);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * What each run or call makes: the card's title, its chain, where it works and its project; nothing for an
 * unreadable file.
 */
export function makesText(view: Pick<ScheduleView, 'title' | 'template' | 'agent' | 'work' | 'project'>): string {
  const chain = view.template ? `template ${view.template}` : (view.agent ?? 'builder');
  const project = view.project === undefined ? '' : `project ${view.project}`;
  const where = view.work === 'general' ? ['no repo', project].filter(Boolean).join(', ') : project || 'this repo';
  return view.title === '' ? '' : `“${view.title}”, ${chain}, ${where}`;
}

/**
 * How a program on this machine calls the webhook, at the server's address, for the Schedules page: with the secret
 * the board keeps, or the variable the server reads it from.
 */
export function webhookCall(view: WebhookView, serverUrl: string): string {
  const secret = view.secret ?? (view.secretEnv ? '$' + view.secretEnv : '<secret>');
  return `curl -X POST -H "x-agent-board-secret: ${secret}" ${serverUrl}/webhooks/${view.name}`;
}

/** Something that makes cards without the user, as the Schedules page lists it. */
export interface Source {
  readonly kind: 'schedule' | 'webhook' | 'issues';
  /** Unique on the page: the kind and the name. */
  readonly key: string;
  readonly name: string;
  /** The project its cards go to, by name; absent when its file names none. */
  readonly project?: string;
  /** When it makes a card, in words. */
  readonly when: string;
  /** The cron time, for a schedule. */
  readonly cron?: string;
  /** What each card it makes gets; empty for a file the server cannot read. */
  readonly makes: string;
  readonly nextRuns: readonly string[];
  /** What stops it, or went wrong; the issue sync can have several. */
  readonly problems: readonly SourceProblem[];
  readonly cards: readonly MadeCardView[];
  /** How a program calls a webhook; for the issue sync, where it reads issues from. */
  readonly detail?: string;
  /** A schedule's or webhook's file as the page edits it. */
  readonly form?: TriggerForm;
  /** A webhook whose secret the board keeps, so the page can make it a new one. */
  readonly ownSecret?: boolean;
  /** A project's issue sync settings, which the page can change. */
  readonly sync?: {
    readonly projectId: string;
    readonly on: boolean;
    readonly chain: string;
    /** The Jira project followed instead of GitHub Issues. */
    readonly jira?: JiraProject;
  };
}

interface SourceProblem {
  readonly text: string;
  readonly url?: string;
}

/** Each kind of source, with how the user adds one and, for files, an example to copy. */
export interface Kind {
  readonly kind: Source['kind'];
  readonly title: string;
  readonly how: string;
  readonly example?: string;
}

export const KINDS: readonly Kind[] = [
  {
    kind: 'schedule',
    title: 'Schedules',
    how: 'Press New schedule, or write schedules/<name>.json in the board’s repo by hand. At each cron time (minute hour day month weekday, the server’s time zone) it puts a card in Ready with the chain you pick. Either way it is a file in the repo, so changes show in git status.',
    example: `{
  "cron": "0 9 * * 1",
  "title": "Check outdated packages",
  "goal": "List outdated npm packages and what upgrading each would break",
  "agent": "investigator",
  "project": "agent-dash"
}`,
  },
  {
    kind: 'webhook',
    title: 'Webhooks',
    how: 'Press New webhook: the board makes its secret, keeps it outside the repo, and shows the call to make. A program on this machine runs that call to put a card in Ready, and can add text to the goal. A hand-written webhooks/<name>.json may instead name "secretEnv", a variable set when the board starts.',
    example: `{
  "title": "Build failed",
  "goal": "Find why the build failed and fix it",
  "template": "build"
}`,
  },
  {
    kind: 'issues',
    title: 'Issues',
    how: 'On a project whose repo is on GitHub, add the label agent-board to an issue, from an account with write access. A project can follow a Jira project instead: pick it on the project’s line here, and add the label agent-board to an issue there from your own account. Either becomes a Backlog card with the build template; a second label such as agent-board:build-check picks another chain, and agent-board:general makes it work outside the repo. Each project’s line here turns its sync off or picks its usual chain.',
  },
];

const problemsOf = (problem: string | undefined): SourceProblem[] => (problem === undefined ? [] : [{ text: problem }]);

const projectOf = (project: string | undefined) => (project === undefined ? {} : { project });

function scheduleSource(view: ScheduleView): Source {
  return {
    kind: 'schedule',
    key: `schedule:${view.name}`,
    name: view.name,
    ...projectOf(view.project),
    when: view.cron === '' ? 'Cannot read' : (cronWords(view.cron) ?? view.cron),
    ...(view.cron === '' ? {} : { cron: view.cron }),
    makes: makesText(view),
    nextRuns: view.nextRuns,
    problems: problemsOf(view.problem),
    cards: view.cards,
    form: triggerForm(view),
  };
}

function webhookSource(view: WebhookView, serverUrl: string): Source {
  return {
    kind: 'webhook',
    key: `webhook:${view.name}`,
    name: view.name,
    ...projectOf(view.project),
    when: view.problem === undefined ? 'When a program calls it' : 'Refuses calls',
    makes: makesText(view),
    nextRuns: [],
    problems: problemsOf(view.problem),
    cards: view.cards,
    ...(view.problem === undefined ? { detail: webhookCall(view, serverUrl) } : {}),
    form: triggerForm(view),
    ownSecret: view.secretEnv === undefined,
  };
}

function issueSource(view: IssueSyncView): Source {
  const issues = view.problems.map(issueProblem);
  const runs = view.everyMinutes > 0 && view.on !== false;
  const chain = view.chain ?? 'build';
  return {
    kind: 'issues',
    key: view.project === undefined ? 'issues' : `issues:${view.project}`,
    name: view.project ?? 'Issues',
    ...projectOf(view.project),
    when: issueWhen(view),
    makes: issueMakes(view, chain),
    nextRuns: [],
    // Turned off is a setting, not a problem: the page says Off.
    problems: [...problemsOf(runs ? view.error : undefined), ...issues],
    cards: view.cards,
    ...(view.repo === undefined && !view.untracked ? {} : { detail: issueSyncLine(view) }),
    ...(view.projectId === undefined ? {} : { sync: syncOf(view, view.projectId, chain) }),
  };
}

/**
 * The settings to save from the form on a project's issue line: whether it is read, its usual chain, and the Jira
 * project when one is picked; nothing when they are as saved.
 */
export function changedIssueSettings(
  saved: NonNullable<Source['sync']>,
  form: { on: boolean; chain: string; jira?: JiraProject },
): ProjectIssueSettings | undefined {
  const next = { on: form.on, chain: form.chain, ...(form.jira ? { jira: form.jira } : {}) };
  const was = { on: saved.on, chain: saved.chain, ...(saved.jira ? { jira: saved.jira } : {}) };
  return JSON.stringify(next) === JSON.stringify(was) ? undefined : next;
}

function issueMakes(view: IssueSyncView, chain: string): string {
  const what = view.jira ? `Jira issue labelled agent-board in project ${view.jira.key}` : 'issue labelled agent-board';
  const where = view.project === undefined ? 'this repo' : `project ${view.project}`;
  return `a card for each new ${what}, ${chain} unless a second label picks the chain, ${where}`;
}

function issueProblem(p: IssueSyncView['problems'][number]): SourceProblem {
  return { text: `${p.key ?? `#${String(p.number)}`} ${p.title}: ${p.problem}`, url: p.url };
}

function syncOf(view: IssueSyncView, projectId: string, chain: string): NonNullable<Source['sync']> {
  return { projectId, on: view.on !== false, chain, ...(view.jira ? { jira: view.jira } : {}) };
}

function issueWhen(view: IssueSyncView): string {
  if (view.everyMinutes <= 0) return 'Off';
  if (view.untracked) return 'Not followed';
  return view.on === false ? 'Off for this project' : `Every ${String(view.everyMinutes)} minutes`;
}

/** One line on where the issue sync reads from and when it last did, or why it reads nothing. */
export function issueSyncLine(view: IssueSyncView): string {
  if (view.untracked) return 'Its repo is not on GitHub. Pick a Jira project to follow its issues instead.';
  if (view.repo === undefined || view.lastSyncAt === undefined) return 'Not synced yet';
  const what = view.jira ? 'Jira issues labelled agent-board in' : 'Issues labelled agent-board on';
  return `${what} ${view.repo}, last read ${formatRunTime(view.lastSyncAt)}`;
}

/**
 * Everything that makes cards without the user, by kind, those with a problem first within each kind. The issue sync
 * is one source per project on GitHub.
 */
export function sources(
  schedules: readonly ScheduleView[],
  webhooks: readonly WebhookView[],
  issues: readonly IssueSyncView[],
  serverUrl: string,
): Source[] {
  const all = [
    ...schedules.map(scheduleSource),
    ...webhooks.map((w) => webhookSource(w, serverUrl)),
    ...issues.map(issueSource),
  ];
  const fine = (s: Source) => Number(s.problems.length === 0);
  return all.sort((a, b) => fine(a) - fine(b));
}

/**
 * Whether the source makes cards in the project picked in the sidebar, matched by name in any case; with no project
 * picked (`undefined`) every source shows. One whose file names no project shows only then.
 */
export function keepsSource(source: Pick<Source, 'project'>, project: string | undefined): boolean {
  return project === undefined || source.project?.toLowerCase() === project.toLowerCase();
}

/** The source the page opens on, or the one picked while it still exists. */
export function pickedSource(all: readonly Source[], picked: string | undefined): Source | undefined {
  return all.find((s) => s.key === picked) ?? all[0];
}

/** How a card a source made went, for its dot and label. */
export type Outcome = 'waiting' | 'running' | 'review' | 'failed' | 'done';

export const OUTCOME_LABEL: Record<Outcome, string> = {
  waiting: 'Waiting',
  running: 'Running',
  review: 'Needs review',
  failed: 'Failed',
  done: 'Done',
};

export function outcome(card: Pick<MadeCardView, 'column' | 'failed'>): Outcome {
  if (card.failed) return 'failed';
  if (card.column === 'needs_review') return 'review';
  if (card.column === 'running' || card.column === 'done') return card.column;
  return 'waiting';
}

/** A time from now in a few characters: "12m", "5h", "3d". */
export function span(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${String(hours)}h` : `${String(Math.round(hours / 24))}d`;
}

/** The timeline's days: two before today and a week after. */
export interface Timeline {
  readonly start: number;
  readonly end: number;
  readonly days: readonly { readonly label: string; readonly percent: number }[];
}

export function timeline(now: Date): Timeline {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2).getTime();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 8).getTime();
  const days = Array.from({ length: 10 }, (_, i) => {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2 + i);
    return {
      label: `${short(WEEKDAYS, day.getDay())} ${String(day.getDate())}`,
      percent: share(day.getTime(), start, end),
    };
  });
  return { start, end, days };
}

function share(at: number, start: number, end: number): number {
  return ((at - start) / (end - start)) * 100;
}

/** Where a time sits on the timeline, from 0 to 100; undefined when it falls outside it. */
export function place(iso: string, line: Pick<Timeline, 'start' | 'end'>): number | undefined {
  const at = Date.parse(iso);
  return at >= line.start && at <= line.end ? share(at, line.start, line.end) : undefined;
}
