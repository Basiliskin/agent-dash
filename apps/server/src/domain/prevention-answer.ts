import type { DroppedIdea } from '@agent-board/events';
import { DomainError } from './domain-error.js';

/** One idea for a prevention card, as the failure analysis gives it. */
export interface PreventionProposal {
  readonly key: string;
  readonly title: string;
  readonly goal: string;
  /** Which session lines show the waste, by id ("4369.0"), and why. */
  readonly evidence: readonly { readonly line: string; readonly why: string }[];
  /** The files and lines on main the fix changes. */
  readonly changes: readonly { readonly file: string; readonly lines: string; readonly what: string }[];
  readonly whyMainLacksIt: string;
  /** How the fix is shown to work: a test that replays the failing pattern, or a manual check when it cannot be. */
  readonly proof: { readonly kind: 'test' | 'manual'; readonly how: string };
}

/** The failure analysis's answer: its proposals, checked, and every idea left out with why. */
export interface AnalysisAnswer {
  readonly proposals: readonly PreventionProposal[];
  readonly dropped: readonly DroppedIdea[];
}

/** Kebab-case, at most 60 characters: "checker-browser-one-origin". */
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY_MAX = 60;

/**
 * Reads the JSON object inside `<analysis>…</analysis>`. A proposal with a missing field, a bad key or evidence that
 * names no line of the failed session (`lineIds`) moves to the dropped ideas with why. An answer with no such object,
 * or one without a list of proposals, cannot be read.
 */
export function readAnalysis(text: string, lineIds: ReadonlySet<string>): AnalysisAnswer {
  const body = /<analysis>([\s\S]*?)<\/analysis>/.exec(text)?.[1];
  if (body === undefined) throw unreadable('it has no <analysis> object');
  const answer = parse(body);
  const proposals = answer['proposals'];
  const given = answer['dropped'];
  if (!Array.isArray(proposals)) throw unreadable('it has no list of proposals');
  const dropped = Array.isArray(given) ? given.flatMap(readDropped) : [];
  const read = proposals.map((p) => readProposal(p, lineIds));
  return {
    proposals: read.flatMap((r) => ('proposal' in r ? [r.proposal] : [])),
    dropped: [...dropped, ...read.flatMap((r) => ('dropped' in r ? [r.dropped] : []))],
  };
}

function parse(body: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    if (isRecord(value)) return value;
  } catch {
    // Reported below, as for any answer that is not an object.
  }
  throw unreadable('its <analysis> is not a JSON object');
}

function unreadable(why: string): DomainError {
  return new DomainError(`The failure analysis's answer could not be read: ${why}`);
}

function readDropped(value: unknown): DroppedIdea[] {
  if (!isRecord(value)) return [];
  const idea = text(value['idea']);
  const why = text(value['why']);
  if (idea === undefined || why === undefined) return [];
  const key = text(value['key']);
  const duplicateOf = text(value['duplicateOf']);
  return [{ idea, why, ...(key === undefined ? {} : { key }), ...(duplicateOf === undefined ? {} : { duplicateOf }) }];
}

type Read = { proposal: PreventionProposal } | { dropped: DroppedIdea };

function readProposal(value: unknown, lineIds: ReadonlySet<string>): Read {
  const record = isRecord(value) ? value : {};
  const key = text(record['key']);
  const title = text(record['title']);
  const idea = title ?? key ?? 'An idea with no title';
  const drop = (why: string): Read => ({ dropped: { idea, why: `Left out: ${why}`, ...(key ? { key } : {}) } });
  if (!goodKey(key)) return drop('its key is not kebab-case of at most 60 characters');
  const fields = { title, ...proposalFields(record) };
  const missing = Object.entries(fields).find(([, v]) => v === undefined)?.[0];
  if (missing !== undefined) return drop(`its ${missing} is missing`);
  const unknown = fields.evidence?.find((e) => !lineIds.has(e.line));
  if (unknown) return drop(`its evidence names line ${unknown.line}, which the failed session does not have`);
  return { proposal: { key, ...(fields as { [K in keyof typeof fields]-?: NonNullable<(typeof fields)[K]> }) } };
}

function goodKey(key: string | undefined): key is string {
  return key !== undefined && KEY.test(key) && key.length <= KEY_MAX;
}

function proposalFields(record: Record<string, unknown>) {
  return {
    goal: text(record['goal']),
    evidence: list(record['evidence'], (e) => {
      const line = typeof e['line'] === 'number' ? String(e['line']) : text(e['line']);
      const why = text(e['why']);
      return line === undefined || why === undefined ? undefined : { line, why };
    }),
    changes: list(record['changes'], (c) => {
      const [file, lines, what] = [text(c['file']), text(c['lines']), text(c['what'])];
      return file === undefined || lines === undefined || what === undefined ? undefined : { file, lines, what };
    }),
    whyMainLacksIt: text(record['whyMainLacksIt']),
    proof: readProof(record['proof']),
  };
}

function readProof(value: unknown): PreventionProposal['proof'] | undefined {
  if (!isRecord(value)) return undefined;
  const how = text(value['how']);
  const kind = value['kind'];
  return how !== undefined && (kind === 'test' || kind === 'manual') ? { kind, how } : undefined;
}

/** A non-empty list whose every item reads; otherwise nothing. */
function list<T>(value: unknown, item: (record: Record<string, unknown>) => T | undefined): T[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const items = value.map((v) => (isRecord(v) ? item(v) : undefined));
  return items.every((i) => i !== undefined) ? items : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
