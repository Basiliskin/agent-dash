import type { BriefingAction, BriefingItem, BriefingProblem, BriefingSource } from '@agent-board/events';
import { DomainError } from './domain-error.js';

/** What the agent's answer holds, checked. */
export interface BriefingAnswer {
  readonly summary: string;
  readonly needsYou: BriefingItem[];
  readonly fyi: BriefingItem[];
  readonly allClear: BriefingItem[];
  readonly actions: BriefingAction[];
  /** The sources the agent says it could not read, then what had to be left out of its answer. */
  readonly problems: BriefingProblem[];
  /** The sources that gave something: an item, or the agent's word that only part of them failed. */
  readonly read: ReadonlySet<BriefingSource>;
}

type Fields = Record<string, unknown>;

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
/** On github.com only, as everywhere else on the board. */
const GITHUB_ITEM = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues)\/\d+/;
/** A Jira issue's own page, on a Jira Cloud site as everywhere else on the board. */
const ISSUE_LINK = /^https:\/\/[a-z0-9][a-z0-9-]*\.atlassian\.net\/browse\/([A-Z0-9_-]+)$/;

/**
 * Reads the JSON object inside `<briefing>…</briefing>`. An answer with no such object, or without a summary, cannot
 * be read and throws. An item or action that breaks the layout is left out and named in the problems, never dropped
 * quietly.
 */
export function readBriefingAnswer(text: string): BriefingAnswer {
  const body = /<briefing>([\s\S]*)<\/briefing>/.exec(text)?.[1];
  if (body === undefined) throw new DomainError('it has no <briefing> object');
  const answer = parse(body);
  const summary = words(answer['summary']);
  if (summary === undefined) throw new DomainError('it has no summary');
  const problems: BriefingProblem[] = [];
  const group = <T>(field: string, read: (entry: Fields) => T): T[] =>
    entries(answer[field]).flatMap((entry) => {
      try {
        return [read(entry)];
      } catch (error) {
        const name = words(entry['title']) ?? words(entry['text']) ?? 'Something with no title';
        problems.push({ what: `Left out: "${name}", because ${(error as Error).message}`, steps: [] });
        return [];
      }
    });
  const failedSources = entries(answer['failedSources']);
  const failed = failedSources.map(failedSource);
  const groups = {
    needsYou: group('needsYou', item),
    fyi: group('fyi', item),
    allClear: group('allClear', item),
    actions: group('actions', action),
  };
  const read = new Set<BriefingSource>([
    ...[...groups.needsYou, ...groups.fyi, ...groups.allClear].map(sourceOf),
    ...failed.flatMap((p, i) => (p.source !== undefined && failedSources[i]?.['partly'] === true ? [p.source] : [])),
  ]);
  return { summary: summary.replaceAll(/\s+/g, ' '), ...groups, problems: [...failed, ...problems], read };
}

function parse(body: string): Fields {
  try {
    const value: unknown = JSON.parse(body);
    if (typeof value === 'object' && value !== null) return value as Fields;
  } catch {
    // Reported below, as for any answer that is not an object.
  }
  throw new DomainError('its <briefing> is not a JSON object');
}

/** A list's entries as objects; one that is not an object has no fields, so it is reported as missing them. */
function entries(value: unknown): Fields[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map((entry: unknown) =>
    typeof entry === 'object' && entry !== null ? (entry as Fields) : {},
  );
}

/** An item, whose link opens its key and nothing else: what the agent read may try to plant another link. */
function item(entry: Fields): BriefingItem {
  const title = words(entry['title']);
  if (title === undefined) throw new Error('it has no title');
  const given = words(entry['key']) ?? '';
  const note = words(entry['note']);
  const more = { title, ...(note === undefined ? {} : { note }) };
  const key = stableKey(given);
  if (GITHUB_ITEM.test(key)) return { key, link: key, ...more };
  const link = words(entry['link']) ?? '';
  if (ISSUE_LINK.exec(link)?.[1] !== key) throw new Error('its link does not open that Jira issue');
  return { key, link, ...more };
}

/** The key without what follows a GitHub address's number, such as `/files`, so it stays the same from day to day. */
function stableKey(given: string): string {
  const url = GITHUB_ITEM.exec(given)?.[0];
  if (url !== undefined) return url;
  if (!ISSUE_KEY.test(given)) throw new Error('its key is not a Jira issue key, or a pull request or issue URL');
  return given;
}

/** The source an item came from, which its key tells. */
export function sourceOf({ key }: BriefingItem): BriefingSource {
  return GITHUB_ITEM.test(key) ? 'github' : 'jira';
}

function action(entry: Fields): BriefingAction {
  const text = words(entry['text']);
  if (text === undefined) throw new Error('it does not say what to do');
  const given = words(entry['key']);
  return { text, ...(given === undefined ? {} : { key: stableKey(given) }), steps: steps(entry['steps']) };
}

/** A source the agent could not read. One the board does not know is still told, as a problem about no source. */
function failedSource(entry: Fields): BriefingProblem {
  const name = words(entry['source']) ?? 'A source with no name';
  const what = words(entry['what']) ?? 'It could not be read';
  const source = name.toLowerCase();
  const known = source === 'github' || source === 'jira';
  return { ...(known ? { source, what } : { what: `${name}: ${what}` }), steps: steps(entry['steps']) };
}

function steps(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((step) => words(step) ?? []) : [];
}

function words(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
