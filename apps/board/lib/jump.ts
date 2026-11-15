import type { AgentView, CardTileView, ProjectView, ScheduleView } from '@agent-board/events';
import { cardAction, needsYou } from './board';
import { columnLabel } from './board-columns';
import { NAV_PAGES } from './nav';
import { filterLabel, filtersTo, projectNames } from './projects';

/** Where picking a Jump item takes the user, or what it does. */
type JumpTarget =
  | { readonly to: 'page'; readonly href: string }
  | { readonly to: 'project'; readonly projectId: string }
  | { readonly to: 'new_card' }
  | {
      readonly to: 'quick';
      readonly action: QuickAction;
      readonly cardId: string;
      readonly busyLabel: string;
      /** Where the card's title starts in the label; the query must reach it, so an action word alone acts on nothing. */
      readonly titleAt: number;
    };

/** The tile's quick actions Jump offers. Kill is left out: a slip of the keys must not end a task. */
export type QuickAction = 'ready' | 'approve' | 'merge';

type JumpKind = 'card' | 'project' | 'agent' | 'schedule' | 'page' | 'action';

export interface JumpItem {
  /** Unique among the items. */
  readonly key: string;
  readonly kind: JumpKind;
  /** What the query is matched against. */
  readonly label: string;
  /** A short line beside the label: where a card is, what a page or action does. */
  readonly detail: string;
  readonly target: JumpTarget;
}

/** What Jump searches over. Agents and schedules are read when it opens, so they may still be missing. */
export interface JumpSources {
  readonly cards: readonly CardTileView[];
  readonly projects: readonly ProjectView[];
  readonly agents: readonly AgentView[];
  readonly schedules: readonly ScheduleView[];
}

/** The page a hash such as `#builder` picks on, so a jump lands on that agent or schedule. */
export function pickHref(path: string, picked: string): string {
  return `${path}#${encodeURIComponent(picked)}`;
}

/** The pick a page's hash asks for, or undefined when there is none. */
export function hashPick(hash: string): string | undefined {
  let picked: string;
  try {
    picked = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return undefined;
  }
  return picked === '' ? undefined : picked;
}

function cardItem(card: CardTileView, names: ReadonlyMap<string, string>, waiting: boolean): JumpItem {
  const project = card.projectId === undefined ? undefined : names.get(card.projectId);
  const where = waiting ? 'waiting on you' : columnLabel(card.column);
  return {
    key: `card:${card.id}`,
    kind: 'card',
    label: card.title,
    detail: project === undefined ? where : `${project} · ${where}`,
    target: { to: 'page', href: `/cards/${card.id}` },
  };
}

const QUICK_DETAIL: Record<QuickAction, string> = {
  ready: 'Starts its chain',
  approve: 'Approves the card',
  merge: 'Merges its pull request',
};

/** What a quick action does; approving a plan edit accepts the edit, it does not approve the card. */
function quickDetail(card: CardTileView, action: QuickAction): string {
  return action === 'approve' && card.review?.reason === 'plan_edit' ? 'Accepts its plan edits' : QUICK_DETAIL[action];
}

function actionItems(cards: readonly CardTileView[]): JumpItem[] {
  const quick = cards.flatMap((card): JumpItem[] => {
    const action = cardAction(card);
    if (action.kind === 'none' || action.kind === 'kill') return [];
    const prefix = `${action.label}: `;
    return [
      {
        key: `${action.kind}:${card.id}`,
        kind: 'action',
        label: prefix + card.title,
        detail: quickDetail(card, action.kind),
        target: {
          to: 'quick',
          action: action.kind,
          cardId: card.id,
          busyLabel: action.busyLabel,
          titleAt: prefix.length,
        },
      },
    ];
  });
  return [newCardItem(), ...quick];
}

function newCardItem(): JumpItem {
  return {
    key: 'new_card',
    kind: 'action',
    label: 'New card',
    detail: 'Opens the new card form',
    target: { to: 'new_card' },
  };
}

function pageItems(): JumpItem[] {
  return NAV_PAGES.map((page) => ({
    key: `page:${page.id}`,
    kind: 'page',
    label: page.label,
    detail: 'Go to page',
    target: { to: 'page', href: page.href },
  }));
}

/** Everything Jump can find: cards, projects, agents, schedules, pages and actions. */
export function jumpItems(sources: JumpSources): JumpItem[] {
  const names = projectNames(sources.projects);
  return [
    ...sources.cards.map((card) => cardItem(card, names, false)),
    ...sources.projects.filter(filtersTo).map((project): JumpItem => ({
      key: `project:${project.id}`,
      kind: 'project',
      label: filterLabel(project),
      detail: `${String(project.cards)} ${project.cards === 1 ? 'card' : 'cards'} · show on the Board`,
      target: { to: 'project', projectId: project.id },
    })),
    ...sources.agents.map((agent): JumpItem => ({
      key: `agent:${agent.name}`,
      kind: 'agent',
      label: agent.name,
      detail: agent.summary,
      target: { to: 'page', href: pickHref('/agents', agent.name) },
    })),
    ...sources.schedules.map((schedule): JumpItem => ({
      key: `schedule:${schedule.name}`,
      kind: 'schedule',
      label: schedule.name,
      detail: schedule.title,
      target: { to: 'page', href: pickHref('/schedules', `schedule:${schedule.name}`) },
    })),
    ...pageItems(),
    ...actionItems(sources.cards),
  ];
}

interface Match {
  readonly score: number;
  /** The label's characters the query matched, by index, to mark them. */
  readonly marks: readonly number[];
}

const isWordStart = (text: string, at: number): boolean => at === 0 || /[\s\-_/:·“]/.test(text.charAt(at - 1));

/**
 * Whether the label holds the query's characters in order, ignoring case and spaces, so "flky e2e" finds
 * "Fix flaky e2e for schedules". The query as one piece scores highest, at a word start most; otherwise each
 * character scores more right after the one before it or at a word start.
 */
export function fuzzyMatch(label: string, query: string): Match | undefined {
  const text = label.toLowerCase();
  const wanted = query.trim().toLowerCase();
  const whole = text.indexOf(wanted);
  if (whole !== -1) {
    const marks = Array.from({ length: wanted.length }, (_, i) => whole + i);
    return { score: 1000 - whole + (isWordStart(text, whole) ? 500 : 0), marks };
  }
  const marks: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of wanted.replace(/\s+/g, '')) {
    const at = text.indexOf(ch, from);
    if (at === -1) return undefined;
    score += (at === from && marks.length > 0 ? 5 : 1) + (isWordStart(text, at) ? 4 : 0);
    marks.push(at);
    from = at + 1;
  }
  return { score, marks };
}

const GROUPS: readonly { kind: JumpKind; label: string; most: number }[] = [
  { kind: 'card', label: 'Cards', most: 6 },
  { kind: 'project', label: 'Projects', most: 3 },
  { kind: 'agent', label: 'Agents', most: 3 },
  { kind: 'schedule', label: 'Schedules', most: 3 },
  { kind: 'page', label: 'Pages', most: 3 },
  { kind: 'action', label: 'Actions', most: 4 },
];

/** A Jump item with the label's characters the query matched. */
export interface JumpHit extends JumpItem {
  readonly marks: readonly number[];
}

export interface JumpGroup {
  readonly label: string;
  readonly items: readonly JumpHit[];
}

/** Whether a match counts: a card's quick action needs the query to reach the card's title, not just the action's words. */
function counts(item: JumpItem, match: Match): boolean {
  const target = item.target;
  return target.to !== 'quick' || match.marks.some((at) => at >= target.titleAt);
}

/**
 * What Jump lists for the query. With no query: the cards that need the user, then the pages and New card. Otherwise
 * the matching items by kind, best match first, a few of each, the kind holding the best match first, so ↵ on the
 * first row picks the best match.
 */
export function jumpGroups(sources: JumpSources, query: string): JumpGroup[] {
  if (query.trim() === '') {
    const names = projectNames(sources.projects);
    const waiting = sources.cards.filter(needsYou).map((card) => cardItem(card, names, true));
    return [
      { label: 'Needs you', items: waiting.map(unmarked) },
      { label: 'Go to', items: [...pageItems(), newCardItem()].map(unmarked) },
    ].filter((group) => group.items.length > 0);
  }
  const hits = jumpItems(sources)
    .flatMap((item) => {
      const match = fuzzyMatch(item.label, query);
      return match && counts(item, match) ? [{ item, match }] : [];
    })
    .sort((a, b) => b.match.score - a.match.score);
  const best = (kind: JumpKind) => hits.findIndex((hit) => hit.item.kind === kind);
  return GROUPS.filter((group) => best(group.kind) !== -1)
    .sort((a, b) => best(a.kind) - best(b.kind))
    .map((group) => ({
      label: group.label,
      items: hits
        .filter((hit) => hit.item.kind === group.kind)
        .slice(0, group.most)
        .map((hit) => ({ ...hit.item, marks: hit.match.marks })),
    }));
}

const unmarked = (item: JumpItem): JumpHit => ({ ...item, marks: [] });

/** A label cut into plain and matched pieces, so the matched characters can be marked. */
export function markedPieces(label: string, marks: readonly number[]): { text: string; marked: boolean }[] {
  const pieces: { text: string; marked: boolean }[] = [];
  label.split('').forEach((ch, i) => {
    const marked = marks.includes(i);
    const last = pieces.at(-1);
    if (last?.marked === marked) pieces[pieces.length - 1] = { text: last.text + ch, marked };
    else pieces.push({ text: ch, marked });
  });
  return pieces;
}

/** Whether the browser runs on an Apple system, from its user agent. */
export function onMac(userAgent: string): boolean {
  return /Mac|iPhone|iPad/.test(userAgent);
}

/**
 * Whether a key press opens Jump: ⌘K on a Mac, Ctrl+K elsewhere. Ctrl+K on a Mac is left alone, since text boxes
 * there use it to delete to the end of the line.
 */
export function opensJump(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey'>, mac: boolean): boolean {
  return (mac ? event.metaKey : event.ctrlKey) && event.key.toLowerCase() === 'k';
}
