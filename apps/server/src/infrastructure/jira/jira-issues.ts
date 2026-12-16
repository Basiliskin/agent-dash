// What the board reads from Jira's answers, the same whether they came through Atlassian's MCP server or Jira's REST
// API: the two give the same issue shape, except that the REST API gives a description as a document tree.
import type { JiraProject } from '@agent-board/events';
import type { TrackedIssue } from '../../application/ports.js';
import { ISSUE_LABEL } from '../../domain/issue-cards.js';

/** An issue as Jira gives it: its key, the fields asked for, and its change history when asked for. */
export interface RawIssue {
  readonly key: string;
  readonly fields: Record<string, unknown>;
  readonly changelog?: { readonly histories?: readonly RawHistory[]; readonly total?: number };
}

/** One change to an issue: who made it, when, and each field it changed. */
export interface RawHistory {
  readonly created: string;
  readonly author?: { readonly accountId?: string };
  readonly items: readonly { field: string; fromString?: string | null; toString?: string | null }[];
}

/** The fields a search reads of each labelled issue. */
export const SEARCH_FIELDS = ['summary', 'description', 'labels', 'status'];

/** The fields read of one issue, beside its change history. */
export const ISSUE_FIELDS = ['status', 'labels', 'creator'];

/** The project's issues with the `agent-board` label that are not Done, oldest first. */
export function labelledJql(project: JiraProject): string {
  return `project = "${project.key}" AND labels = "${ISSUE_LABEL}" AND statusCategory != Done ORDER BY created ASC`;
}

export function jiraIssueUrl(site: string, key: string): string {
  return `https://${site}/browse/${key}`;
}

/** A labelled issue as the sync takes it. */
export function trackedJiraIssue(site: string, issue: RawIssue): TrackedIssue {
  const { summary, description } = issue.fields;
  return {
    number: Number(issue.key.split('-').at(-1)),
    key: issue.key,
    title: typeof summary === 'string' ? summary : issue.key,
    body: descriptionText(description),
    url: jiraIssueUrl(site, issue.key),
    labels: labelsOf(issue),
  };
}

export function labelsOf(issue: RawIssue): string[] {
  const { labels } = issue.fields;
  return Array.isArray(labels) ? labels.filter((l): l is string => typeof l === 'string') : [];
}

/** Whether the issue's status is in Jira's Done category. */
export function isDone(issue: RawIssue): boolean {
  const category = (issue.fields['status'] as { statusCategory?: { key?: string; name?: string } } | undefined)
    ?.statusCategory;
  return category?.key === 'done' || category?.name === 'Done';
}

/**
 * The account that last added the `agent-board` label: the newest change that put it on, or the issue's creator
 * when it was made with the label and no change added it since.
 */
export function lastLabeller(issue: RawIssue): string | undefined {
  const histories = [...(issue.changelog?.histories ?? [])].sort((a, b) => time(b.created) - time(a.created));
  const added = histories.find((h) =>
    h.items.some((item) => item.field === 'labels' && hasLabel(item.toString) && !hasLabel(item.fromString)),
  );
  if (added) return added.author?.accountId;
  return (issue.fields['creator'] as { accountId?: string } | undefined)?.accountId;
}

/**
 * Every account that wrote the issue's text: its creator, and each one whose change set its summary or description.
 * An account Jira no longer names is left out, so its change cannot count as anyone's. When the answer holds no
 * change history, or only part of it (Jira's REST API sends at most 100 changes, with `total` the real count), an
 * unknown writer is added too: a change the board did not see could have been anyone's.
 */
export function textWriters(issue: RawIssue): (string | undefined)[] {
  const creator = (issue.fields['creator'] as { accountId?: string } | undefined)?.accountId;
  const histories = issue.changelog?.histories ?? [];
  const editors = histories
    .filter((h) => h.items.some((item) => item.field === 'summary' || item.field === 'description'))
    .map((h) => h.author?.accountId);
  const total = issue.changelog?.total;
  const whole = typeof total === 'number' && histories.length >= total;
  return whole ? [creator, ...editors] : [creator, ...editors, undefined];
}

/** Jira writes times such as "2026-11-12T17:13:05.000+0200", with no colon in the offset. */
function time(at: string): number {
  return Date.parse(at.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
}

function hasLabel(labels: string | null | undefined): boolean {
  return (labels ?? '').split(/\s+/).includes(ISSUE_LABEL);
}

/** A description as text: Markdown as the MCP server gives it, or the words of the REST API's document tree. */
export function descriptionText(description: unknown): string {
  if (typeof description === 'string') return description;
  return blockText(description).trim();
}

interface DocNode {
  type?: string;
  text?: string;
  content?: DocNode[];
}

const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'rule']);

function blockText(node: unknown): string {
  if (typeof node !== 'object' || node === null) return '';
  const { type, text, content } = node as DocNode;
  if (type === 'text') return text ?? '';
  if (type === 'hardBreak') return '\n';
  const inner = (content ?? []).map(blockText).join('');
  return BLOCKS.has(type ?? '') ? `${inner}\n` : inner;
}

/** A comment as a REST API document: one paragraph, each web address in it a link. */
export function commentDocument(text: string): object {
  const parts = text.split(/(https?:\/\/\S+)/).filter((part) => part !== '');
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: parts.map((part) =>
          /^https?:\/\//.test(part)
            ? { type: 'text', text: part, marks: [{ type: 'link', attrs: { href: part } }] }
            : { type: 'text', text: part },
        ),
      },
    ],
  };
}
