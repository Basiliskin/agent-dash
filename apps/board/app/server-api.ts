import type {
  AgentView,
  BackupFile,
  BackupPicks,
  RestorePreviewView,
  RestoreResultView,
  RestoreTake,
  AutoBoardView,
  BacklogCardKind,
  BranchesDeletedView,
  BranchUpdateView,
  Briefing,
  CapacityView,
  CardDetailView,
  CardSummaryView,
  CardTileView,
  EditedChainStep,
  FleetView,
  StatsDays,
  StatsView,
  HelpArticleView,
  HelpStepView,
  IssueSyncView,
  LessonView,
  LimitsView,
  ProjectFields,
  ProjectIssueSettings,
  ProjectReview,
  ProjectBranchesView,
  ProjectView,
  PullRequestView,
  RoutineTrialView,
  RoutineView,
  RoutineWriterMessage,
  RoutineWriterReply,
  ScheduleView,
  ServiceView,
  WebhookView,
  TemplateView,
  ToolchainView,
  ToolServerView,
  TraceEntryView,
  WorkFileContentView,
  WorkFileView,
} from '@agent-board/events';
import type { RoutineBody } from '../lib/routine-form';
import type { TriggerBody } from '../lib/trigger-form';
import type { AttachmentBody } from '../lib/attachments';
import type { NewCardInput } from '../lib/new-card';
import type { NewTemplateBody } from '../lib/chain-composer';
import type { NewAgentBody } from '../lib/new-agent';
import type { LimitKey } from '../lib/settings';
import { API_PREFIX } from '../lib/forwarding';
import { loginRedirect } from '../lib/login';

/** Limits to save: a number sets one, and null clears it so it follows the next scope. */
type LimitsBody = Partial<Record<LimitKey, number | null>>;

/**
 * The NestJS server, through the board's own address: the board forwards /api to it, so the browser sees one address.
 * The board holds no rules: it only calls these endpoints.
 */
export const SERVER_URL = API_PREFIX;

/** The server's own address, for the curl line a webhook is called with from this machine. */
export const WEBHOOK_SERVER_URL = 'http://localhost:4311';

/** What the Edit form saves: the title and goal, and the whole chain when it is edited. */
interface CardEditBody {
  readonly title: string;
  readonly goal: string;
  readonly tasks?: readonly EditedChainStep[] | undefined;
}

interface ServerApi {
  board(): Promise<CardTileView[]>;
  /** The archived cards, the most recently archived first. */
  archived(): Promise<CardTileView[]>;
  /** Moves a Done card from the Board to the Archive page, or back. */
  archive(id: string, archived: boolean): Promise<CardSummaryView>;
  /** Deletes a Done card for good. */
  deleteCard(id: string): Promise<CardSummaryView>;
  /** Changes a Backlog or Ready card's title and goal before it starts; files go with the goal. */
  /** Saves the Edit form: the title and goal, files added to the goal, and the whole chain when it is edited. */
  editCard(id: string, edit: CardEditBody, attachments?: readonly AttachmentBody[]): Promise<CardSummaryView>;
  /** Archives or restores several cards, one after another; stops at the first the server refuses. */
  archiveMany(ids: readonly string[], archived: boolean): Promise<void>;
  /** Deletes several Done cards for good, one after another; stops at the first the server refuses. */
  deleteMany(ids: readonly string[]): Promise<void>;
  card(id: string): Promise<CardDetailView>;
  createCard(input: NewCardInput, attachments?: readonly AttachmentBody[]): Promise<CardSummaryView>;
  moveToReady(id: string): Promise<CardSummaryView>;
  /** A note is needed at a checkpoint, where it says what the user decided; files can go with it there. */
  approve(id: string, note?: string, attachments?: readonly AttachmentBody[]): Promise<CardSummaryView>;
  /** Finishes a repo card whose agents committed nothing, which a plain approve refuses. */
  finishWithoutChanges(id: string): Promise<CardSummaryView>;
  stopAtCheckpoint(id: string, note: string, attachments?: readonly AttachmentBody[]): Promise<CardSummaryView>;
  pause(id: string): Promise<CardSummaryView>;
  resume(id: string): Promise<CardSummaryView>;
  kill(id: string): Promise<CardSummaryView>;
  /** Gives up on a card whose task failed: the rest of its chain is cancelled and it moves to Done. */
  discard(id: string): Promise<CardSummaryView>;
  reject(
    id: string,
    comment: string,
    lesson: boolean,
    attachments?: readonly AttachmentBody[],
  ): Promise<CardSummaryView>;
  /** Sends a failed task back to its agent to fix what it left out. */
  askToFix(id: string): Promise<CardSummaryView>;
  /** Answers the questions the card's agent asked, one answer for each, in order. */
  answer(id: string, answers: readonly string[], attachments?: readonly AttachmentBody[]): Promise<CardSummaryView>;
  /** Gives the card its own, higher cost limit. */
  raiseCostLimit(id: string, limitUsd: number): Promise<CardSummaryView>;
  mergePullRequest(id: string): Promise<CardSummaryView>;
  /** A Done card's pull request as GitHub sees it now. */
  pullRequest(id: string): Promise<PullRequestView>;
  /** Merges the pull request's base into it; on conflicts the card goes back to Running to resolve them. */
  updateBranch(id: string): Promise<BranchUpdateView>;
  agents(): Promise<AgentView[]>;
  /** Makes `agents/<name>/` from a skill folder; answers with every agent. */
  createAgent(body: NewAgentBody): Promise<AgentView[]>;
  templates(): Promise<TemplateView[]>;
  /** Makes `templates/<name>.json` from a composed chain; answers with every template. */
  createTemplate(body: NewTemplateBody): Promise<TemplateView[]>;
  trace(id: string): Promise<TraceEntryView[]>;
  files(id: string): Promise<WorkFileView[]>;
  file(id: string, path: string): Promise<WorkFileContentView>;
  capacity(): Promise<CapacityView>;
  fleet(): Promise<FleetView>;
  /** Every project's numbers over the last 7, 30 or 90 days. */
  stats(days: StatsDays): Promise<StatsView>;
  schedules(): Promise<ScheduleView[]>;
  issues(): Promise<IssueSyncView[]>;
  webhooks(): Promise<WebhookView[]>;
  /** Every routine with its briefings, newest first. */
  routines(): Promise<RoutineView[]>;
  /** Run now: starts making a briefing, and answers at once. */
  runRoutine(name: string): Promise<RoutineView[]>;
  /** The routine writer's next message, from the whole talk and the draft on the page. */
  askRoutineWriter(messages: readonly RoutineWriterMessage[], draft?: RoutineBody): Promise<RoutineWriterReply>;
  /** Starts a trial briefing from a draft, and answers at once; `trial` has the briefing once it is made. */
  startTrial(body: RoutineBody): Promise<RoutineTrialView>;
  trial(id: string): Promise<RoutineTrialView>;
  /** Makes (no `name`; the body has it) or changes a routine's file. */
  saveRoutine(name: string | undefined, body: RoutineBody): Promise<RoutineView[]>;
  deleteRoutine(name: string): Promise<RoutineView[]>;
  /** Opens a briefing: marks it Read and answers with all of it. */
  openBriefing(id: string): Promise<Briefing>;
  /** Marks every briefing Read. */
  readAllBriefings(): Promise<RoutineView[]>;
  lessons(): Promise<LessonView[]>;
  lessonAction(id: string, action: 'accept' | 'discard' | 'redraft'): Promise<LessonView>;
  projects(): Promise<ProjectView[]>;
  /** The project's task branches, each with whether it is safe to delete. */
  projectBranches(id: string): Promise<ProjectBranchesView>;
  /** Deletes local task branches; `confirm` lets ones to check first go too. */
  deleteBranches(id: string, branches: readonly string[], confirm: boolean): Promise<BranchesDeletedView>;
  createProject(fields: ProjectFields): Promise<ProjectView>;
  editProject(id: string, fields: ProjectFields): Promise<ProjectView>;
  archiveProject(id: string, archived: boolean): Promise<ProjectView>;
  setProjectIssues(id: string, settings: ProjectIssueSettings): Promise<ProjectView>;
  /** Every file in `tools/`, for the Projects page's picker. */
  toolServers(): Promise<ToolServerView[]>;
  /** Ticks the project's per-project tool servers on; the others are off for its cards. */
  setProjectToolServers(id: string, toolServers: readonly string[]): Promise<ProjectView>;
  /** Every file in `toolchains/`, for the Projects page's picker. */
  toolchains(): Promise<ToolchainView[]>;
  /** Turns the project's toolchains on, and picks whether each task builds in its own folder. */
  setProjectToolchains(id: string, toolchains: readonly string[], buildPerTask: boolean): Promise<ProjectView>;
  /** Every file in `services/`, for the Projects page's picker. */
  services(): Promise<ServiceView[]>;
  /** Ticks the project's services on; the others are off for its cards. */
  setProjectServices(id: string, services: readonly string[]): Promise<ProjectView>;
  /** Sets the review steps every new repo card of the project gets, and how strict they are. */
  setProjectReview(id: string, review: ProjectReview): Promise<ProjectView>;
  /** Picks the project's colour, `#rrggbb`, or with `undefined` goes back to the one worked out from its id. */
  setProjectColor(id: string, color: string | undefined): Promise<ProjectView>;
  /** Picks which kinds of new card the project moves to Ready as soon as they are made; none turns it off. */
  setProjectReadyAtOnce(id: string, readyAtOnce: readonly BacklogCardKind[]): Promise<ProjectView>;
  setProjectLimit(id: string, limit: number | undefined): Promise<ProjectView>;
  /** Sets the command the server runs outside the sandbox after each task that commits; `undefined` takes it off. */
  setProjectCheck(id: string, check: { command: string; timeoutMinutes?: number } | undefined): Promise<ProjectView>;
  /** Makes (`name` in the body) or changes a schedule's or webhook's file; answers with every one of its kind. */
  saveTrigger(kind: 'schedule' | 'webhook', name: string | undefined, body: TriggerBody): Promise<unknown>;
  deleteTrigger(kind: 'schedule' | 'webhook', name: string): Promise<unknown>;
  renewWebhookSecret(name: string): Promise<WebhookView[]>;
  /** Every help article, in contents order. */
  help(): Promise<HelpArticleView[]>;
  /** The Getting started checklist, each step ticked by what the server sees. Takes a few seconds. */
  gettingStarted(): Promise<HelpStepView[]>;
  /** The default limits and each agent's: the Settings page. */
  limits(): Promise<LimitsView>;
  /** Saves the default limits (no agent) or one agent's; answers with the whole page. */
  saveLimits(agent: string | undefined, body: LimitsBody): Promise<LimitsView>;
  /** The switch in Settings, and what Auto does with every card. */
  auto(): Promise<AutoBoardView>;
  /** Turns Auto on or off in Settings. */
  saveAuto(on: boolean): Promise<AutoBoardView>;
  /** A backup of the parts picked; secrets need the passphrase that locks them. */
  backup(picks: BackupPicks, passphrase: string): Promise<BackupFile>;
  /** What restoring the backup would do; with the passphrase, its secrets too. */
  previewRestore(file: unknown, passphrase: string): Promise<RestorePreviewView>;
  /** Restores the items taken from the backup. */
  restore(file: unknown, passphrase: string, take: readonly RestoreTake[]): Promise<RestoreResultView>;
  /** Sets the card's own Auto switch; null makes it follow Settings again. */
  setCardAuto(id: string, auto: boolean | null): Promise<AutoBoardView>;
  /** Turns the card's Auto merge on or off. */
  setCardAutoMerge(id: string, on: boolean): Promise<AutoBoardView>;
  /** Stops the reply Auto is about to send: the stop waits for the user. */
  undoAuto(id: string): Promise<AutoBoardView>;
  /** Sends the reply Auto is about to send without waiting. */
  sendAutoNow(id: string): Promise<AutoBoardView>;
  liveUrl(id: string): string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json' },
  });
  // From another device the server wants a login: go to the login page, which comes back here afterwards.
  const login = loginRedirect(response.status, window.location);
  if (login !== undefined) window.location.assign(login);
  const body = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? `Server answered ${String(response.status)}`);
  return body;
}

/**
 * Sends the password; the server sets the login cookie. A wrong password, or logins waiting after too many, throws
 * the server's message, without the 401 redirect of other calls.
 */
export async function logIn(password: string): Promise<void> {
  const response = await fetch(`${SERVER_URL}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  throw new Error(body.message ?? `Server answered ${String(response.status)}`);
}

export const serverApi: ServerApi = {
  board: () => call('/cards'),
  archived: () => call('/cards/archived'),
  archive: (id, archived) => call(`/cards/${id}/${archived ? 'archive' : 'restore'}`, { method: 'POST' }),
  deleteCard: (id) => call(`/cards/${id}`, { method: 'DELETE' }),
  editCard: (id, edit, attachments = []) =>
    call(`/cards/${id}`, { method: 'PUT', body: JSON.stringify({ ...edit, attachments }) }),
  archiveMany: (ids, archived) => inTurn(ids, (id) => serverApi.archive(id, archived)),
  deleteMany: (ids) => inTurn(ids, (id) => serverApi.deleteCard(id)),
  card: (id) => call(`/cards/${id}`),
  createCard: (input, attachments = []) =>
    call('/cards', { method: 'POST', body: JSON.stringify({ ...input, attachments }) }),
  moveToReady: (id) => call(`/cards/${id}/ready`, { method: 'POST' }),
  askToFix: (id) => call(`/cards/${id}/fix`, { method: 'POST' }),
  answer: (id, answers, attachments = []) =>
    call(`/cards/${id}/answers`, { method: 'POST', body: JSON.stringify({ answers, attachments }) }),
  mergePullRequest: (id) => call(`/cards/${id}/merge`, { method: 'POST' }),
  pullRequest: (id) => call(`/cards/${id}/pull-request`),
  updateBranch: (id) => call(`/cards/${id}/update-branch`, { method: 'POST' }),
  raiseCostLimit: (id, limitUsd) =>
    call(`/cards/${id}/cost-limit`, { method: 'POST', body: JSON.stringify({ limitUsd }) }),
  approve: (id, note, attachments = []) =>
    call(`/cards/${id}/approve`, {
      method: 'POST',
      ...(note === undefined ? {} : { body: JSON.stringify({ note, attachments }) }),
    }),
  finishWithoutChanges: (id) =>
    call(`/cards/${id}/approve`, { method: 'POST', body: JSON.stringify({ withoutChanges: true }) }),
  stopAtCheckpoint: (id, note, attachments = []) =>
    call(`/cards/${id}/stop`, { method: 'POST', body: JSON.stringify({ note, attachments }) }),
  pause: (id) => call(`/cards/${id}/pause`, { method: 'POST' }),
  resume: (id) => call(`/cards/${id}/resume`, { method: 'POST' }),
  kill: (id) => call(`/cards/${id}/kill`, { method: 'POST' }),
  discard: (id) => call(`/cards/${id}/discard`, { method: 'POST' }),
  reject: (id, comment, lesson, attachments = []) =>
    call(`/cards/${id}/reject`, { method: 'POST', body: JSON.stringify({ comment, lesson, attachments }) }),
  agents: () => call('/agents'),
  createAgent: (body) => call('/agents', { method: 'POST', body: JSON.stringify(body) }),
  templates: () => call('/templates'),
  createTemplate: (body) => call('/templates', { method: 'POST', body: JSON.stringify(body) }),
  trace: (id) => call(`/cards/${id}/trace`),
  files: (id) => call(`/cards/${id}/files`),
  file: (id, path) => call(`/cards/${id}/file?path=${encodeURIComponent(path)}`),
  capacity: () => call('/capacity'),
  fleet: () => call('/fleet'),
  stats: (days) => call(`/stats?days=${String(days)}`),
  schedules: () => call('/schedules'),
  issues: () => call('/issues'),
  webhooks: () => call('/webhooks'),
  routines: () => call('/routines'),
  runRoutine: (name) => call(`/routines/${encodeURIComponent(name)}/run`, { method: 'POST' }),
  askRoutineWriter: (messages, draft) =>
    call('/routines/writer', { method: 'POST', body: JSON.stringify({ messages, draft }) }),
  startTrial: (body) => call('/routines/trials', { method: 'POST', body: JSON.stringify(body) }),
  trial: (id) => call(`/routines/trials/${encodeURIComponent(id)}`),
  saveRoutine: (name, body) =>
    call(name === undefined ? '/routines' : `/routines/${encodeURIComponent(name)}`, {
      method: name === undefined ? 'POST' : 'PUT',
      body: JSON.stringify(body),
    }),
  deleteRoutine: (name) => call(`/routines/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  openBriefing: (id) => call(`/briefings/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  readAllBriefings: () => call('/briefings/read', { method: 'POST' }),
  lessons: () => call('/lessons'),
  lessonAction: (id, action) => call(`/lessons/${id}/${action}`, { method: 'POST' }),
  projects: () => call('/projects'),
  projectBranches: (id) => call(`/projects/${id}/branches`),
  deleteBranches: (id, branches, confirm) =>
    call(`/projects/${id}/branches`, { method: 'DELETE', body: JSON.stringify({ branches, confirm }) }),
  createProject: (fields) => call('/projects', { method: 'POST', body: JSON.stringify(fields) }),
  editProject: (id, fields) => call(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(fields) }),
  archiveProject: (id, archived) => call(`/projects/${id}/${archived ? 'archive' : 'restore'}`, { method: 'POST' }),
  setProjectIssues: (id, settings) => call(`/projects/${id}/issues`, { method: 'PUT', body: JSON.stringify(settings) }),
  toolServers: () => call('/tool-servers'),
  setProjectColor: (id, color) =>
    call(`/projects/${id}/color`, { method: 'PUT', body: JSON.stringify({ color: color ?? null }) }),
  setProjectLimit: (id, limit) =>
    call(`/projects/${id}/limit`, { method: 'PUT', body: JSON.stringify({ limit: limit ?? null }) }),
  setProjectCheck: (id, check) =>
    call(`/projects/${id}/check`, { method: 'PUT', body: JSON.stringify({ check: check ?? null }) }),
  setProjectToolServers: (id, toolServers) =>
    call(`/projects/${id}/tool-servers`, { method: 'PUT', body: JSON.stringify({ toolServers }) }),
  toolchains: () => call('/toolchains'),
  setProjectToolchains: (id, toolchains, buildPerTask) =>
    call(`/projects/${id}/toolchains`, { method: 'PUT', body: JSON.stringify({ toolchains, buildPerTask }) }),
  services: () => call('/services'),
  setProjectServices: (id, services) =>
    call(`/projects/${id}/services`, { method: 'PUT', body: JSON.stringify({ services }) }),
  setProjectReview: (id, review) => call(`/projects/${id}/review`, { method: 'PUT', body: JSON.stringify(review) }),
  setProjectReadyAtOnce: (id, readyAtOnce) =>
    call(`/projects/${id}/ready-at-once`, { method: 'PUT', body: JSON.stringify({ readyAtOnce }) }),
  saveTrigger: (kind, name, body) =>
    call(name === undefined ? `/${kind}s` : `/${kind}s/${encodeURIComponent(name)}`, {
      method: name === undefined ? 'POST' : 'PUT',
      body: JSON.stringify(body),
    }),
  deleteTrigger: (kind, name) => call(`/${kind}s/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  renewWebhookSecret: (name) => call(`/webhooks/${encodeURIComponent(name)}/secret`, { method: 'POST' }),
  help: () => call('/help'),
  gettingStarted: () => call('/help/getting-started'),
  limits: () => call('/limits'),
  saveLimits: (agent, body) =>
    call(agent === undefined ? '/limits' : `/limits/agents/${encodeURIComponent(agent)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  auto: () => call('/auto'),
  saveAuto: (on) => call('/auto', { method: 'PUT', body: JSON.stringify({ on }) }),
  backup: (picks, passphrase) => call('/backup', { method: 'POST', body: JSON.stringify({ picks, passphrase }) }),
  previewRestore: (file, passphrase) =>
    call('/restore/preview', { method: 'POST', body: JSON.stringify({ file, passphrase }) }),
  restore: (file, passphrase, take) =>
    call('/restore', { method: 'POST', body: JSON.stringify({ file, passphrase, take }) }),
  setCardAuto: (id, auto) => call(`/cards/${id}/auto`, { method: 'PUT', body: JSON.stringify({ auto }) }),
  setCardAutoMerge: (id, on) => call(`/cards/${id}/auto-merge`, { method: 'PUT', body: JSON.stringify({ on }) }),
  undoAuto: (id) => call(`/cards/${id}/auto/undo`, { method: 'POST' }),
  sendAutoNow: (id) => call(`/cards/${id}/auto/send`, { method: 'POST' }),
  liveUrl: (id) => `${SERVER_URL}/cards/${id}/live`,
};

/** Calls `each` for every id, waiting for one answer before the next call. */
async function inTurn(ids: readonly string[], each: (id: string) => Promise<unknown>): Promise<void> {
  for (const id of ids) await each(id);
}
