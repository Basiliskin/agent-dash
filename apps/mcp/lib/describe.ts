import type {
  AgentView,
  CardColumn,
  CardDetailView,
  CardReviewView,
  CardSummaryView,
  CardTileView,
  HandoffNote,
  ProjectSettingsProposal,
  ProjectView,
  TemplateView,
} from '@agent-board/events';

/** How the board names its columns. */
const COLUMNS: Record<CardColumn, string> = {
  backlog: 'Backlog',
  ready: 'Ready',
  running: 'Running',
  needs_review: 'Needs review',
  done: 'Done',
};

/** Why a card waits in Needs review, in the board's words. */
const REASONS: Record<CardReviewView['reason'], string> = {
  chain_finished: 'Finished',
  plan_edit: 'Plan edits to approve',
  task_failed: 'A task failed',
  resume_failed: 'A task could not resume',
  checkpoint: 'Checkpoint',
  questions: 'Questions',
  blocking_findings: 'Blocking findings',
  review_notes: 'Review notes',
};

/** The start of a card's id, enough to name it to the Board MCP's tools. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** One line per card: its short id, title, column and, while it waits on the user, why. */
export function describeTiles(tiles: readonly CardTileView[]): string {
  if (tiles.length === 0) return 'No cards.';
  return tiles.map(tileLine).join('\n');
}

/** The cards waiting in Needs review, each with why and what it waits on. */
export function describeNeedsYou(tiles: readonly CardTileView[]): string {
  const waiting = tiles.filter((t) => t.column === 'needs_review');
  if (waiting.length === 0) return 'Nothing needs you.';
  return waiting.map((t) => `${tileLine(t)}\n  ${t.review?.summary ?? ''}`.trimEnd()).join('\n');
}

function tileLine(tile: CardTileView): string {
  const why = tile.review ? `: ${REASONS[tile.review.reason]}` : '';
  return `- ${shortId(tile.id)} ${tile.title} [${COLUMNS[tile.column]}${why}]`;
}

/** What a tool did to a card, and where the card is now. */
export function describeDone(what: string, card: CardSummaryView): string {
  return `${what}: ${card.title} (${shortId(card.id)}) is in ${COLUMNS[card.column]}.`;
}

/** A card in full: its goal, chain, last handoff note and, while it waits on the user, why and what can be done. */
export function describeCard(card: CardDetailView): string {
  const lines = [
    `${card.title} (${card.id}) in ${COLUMNS[card.column]}`,
    `Goal: ${card.goal}`,
    `Cost: $${card.costUsd.toFixed(2)} of $${card.costLimitUsd.toFixed(2)}`,
    ...(card.pullRequestUrl ? [`Pull request: ${card.pullRequestUrl}`] : []),
    'Tasks:',
    ...card.tasks.map((t, i) => `${String(i + 1)}. ${t.agent}: ${t.title} (${t.status})`),
    ...lastNote(card),
    ...(card.review ? waiting(card, card.review) : []),
  ];
  return lines.join('\n');
}

function lastNote(card: CardDetailView): string[] {
  const task = [...card.tasks].reverse().find((t) => t.handoffNote !== undefined);
  if (!task?.handoffNote) return [];
  return [`Last handoff note, from ${task.agent}:`, ...noteLines(task.handoffNote)];
}

function noteLines(note: HandoffNote): string[] {
  return [`Done: ${note.done}`, `Found: ${note.found}`, `Left: ${note.left}`, `Risks: ${note.risks}`];
}

/** The project settings approving a setup card applies. */
function settingsLines(settings: ProjectSettingsProposal): string[] {
  const list = (names: readonly string[]): string => (names.length === 0 ? 'none' : names.join(', '));
  return [
    'Approving sets the project’s settings:',
    `- Toolchains: ${list(settings.toolchains)}`,
    ...(settings.services === undefined ? [] : [`- Services: ${list(settings.services)}`]),
    `- Review steps: ${list(settings.reviewSteps)}`,
    `- Strictness: ${settings.strictness ?? 'unchanged'}`,
  ];
}

/** What the card's review steps found, and the project settings a setup card proposes. */
function reviewFindings(review: CardReviewView): string[] {
  return [
    ...numbered('Blocking findings', review.blocking?.findings ?? []),
    ...numbered('Review notes', review.notes?.notes ?? []),
    ...(review.settings === undefined ? [] : settingsLines(review.settings)),
  ];
}

function waiting(card: CardDetailView, review: CardReviewView): string[] {
  return [
    `Waits on you: ${REASONS[review.reason]}: ${review.summary}`,
    ...reviewFindings(review),
    ...numbered(
      'Questions',
      (review.questions ?? []).map(
        (q) => `${q.text} (recommended: ${[q.recommended, ...(q.alternatives ?? [])].join('; or: ')})`,
      ),
    ),
    ...listed(
      'Proposed plan edits',
      (card.proposal?.edits ?? []).map((e) => `${e.description}: ${e.reason}`),
    ),
    ...listed(
      'The agent suggests',
      (review.replies ?? []).map((r) => `${r.action}: ${r.text}`),
    ),
    ...(review.sendBackDraft?.status === 'written'
      ? [`Send-back comment the board wrote: ${review.sendBackDraft.comment}`]
      : []),
    `You can: ${actions(card, review).join(', ')}`,
  ];
}

function numbered(heading: string, items: readonly string[]): string[] {
  return items.length === 0 ? [] : [`${heading}:`, ...items.map((item, i) => `${String(i + 1)}. ${item}`)];
}

function listed(heading: string, items: readonly string[]): string[] {
  return items.length === 0 ? [] : [`${heading}:`, ...items.map((item) => `- ${item}`)];
}

/**
 * The tools that answer the card where it waits, as the board's own replies there do. Over its cost limit, the server
 * refuses anything that runs the agent again, so only approving is left.
 */
export function actions(card: Pick<CardDetailView, 'costUsd' | 'costLimitUsd'>, review: CardReviewView): string[] {
  const all = review.noChanges ? NO_CHANGES : ACTIONS[review.reason](review);
  if (card.costUsd < card.costLimitUsd) return all;
  const left = all.filter((a) => /^(approve|stop_at_checkpoint|finish)/.test(a));
  return [...left, 'nothing that runs the agent again: the card is over its cost limit, raise it on the board'];
}

/** A card whose agents committed nothing: the server refuses a plain approve, and only the board can finish it. */
const NO_CHANGES = ['send_back', 'finish it without changes, on the board only'];

const ACTIONS: Record<CardReviewView['reason'], (review: CardReviewView) => string[]> = {
  chain_finished: () => ['approve', 'send_back'],
  plan_edit: () => ['approve (applies the plan edits)', 'send_back (drops them)'],
  task_failed: (review) => [...(review.fixable ? ['ask_to_fix'] : []), 'send_back'],
  resume_failed: () => ['send_back'],
  checkpoint: () => ['approve (with a note, passes the checkpoint)', 'stop_at_checkpoint (with a note)', 'send_back'],
  questions: () => ['answer_questions'],
  blocking_findings: () => ['send_back (with the findings)', 'approve (goes on despite them)'],
  review_notes: () => ['approve (goes on, the notes noted)', 'send_back (with the notes you want fixed)'],
};

/** What a new card can be: the projects to put it in, the templates and agents to run on it. */
export function describeChoices(
  projects: readonly ProjectView[],
  templates: readonly TemplateView[],
  agents: readonly AgentView[],
): string {
  return [
    'Projects:',
    ...projects.filter((p) => !p.archived).map((p) => `- ${p.name} (${p.id}): ${p.folder}`),
    'Templates:',
    ...templates.map((t) => `- ${t.name}: ${t.summary} (${t.tasks.map((s) => s.agent).join(' > ')})`),
    'Agents:',
    ...agents.map((a) => `- ${a.name}: ${a.summary}`),
  ].join('\n');
}
