import { describe, expect, it } from 'vitest';
import {
  commentDocument,
  descriptionText,
  isDone,
  ISSUE_FIELDS,
  labelledJql,
  labelsOf,
  lastLabeller,
  textWriters,
  SEARCH_FIELDS,
  jiraIssueUrl,
  trackedJiraIssue,
  type RawHistory,
  type RawIssue,
} from './jira-issues.js';

const issue = (fields: Record<string, unknown>, histories: RawHistory[] = []): RawIssue => ({
  key: 'SHOP-12',
  fields,
  changelog: { histories, total: histories.length },
});

describe('reading Jira issues', () => {
  it('asks for the labelled issues not Done, with the fields the sync needs', () => {
    expect(labelledJql({ site: 's', key: 'SHOP' })).toBe(
      'project = "SHOP" AND labels = "agent-board" AND statusCategory != Done ORDER BY created ASC',
    );
    expect(SEARCH_FIELDS).toContain('description');
    expect(ISSUE_FIELDS).toContain('creator');
    expect(jiraIssueUrl('acme.atlassian.net', 'SHOP-12')).toBe('https://acme.atlassian.net/browse/SHOP-12');
  });

  it('takes an issue’s number, title, text and labels, with its key when the title is missing', () => {
    expect(
      trackedJiraIssue('a.atlassian.net', issue({ summary: 'Fix', description: 'Do it', labels: ['x', 3] })),
    ).toEqual({
      number: 12,
      key: 'SHOP-12',
      title: 'Fix',
      body: 'Do it',
      url: 'https://a.atlassian.net/browse/SHOP-12',
      labels: ['x'],
    });
    expect(trackedJiraIssue('a', issue({})).title).toBe('SHOP-12');
    expect(labelsOf(issue({ labels: 'x' }))).toEqual([]);
  });

  it('counts a status as Done by its category, by key or by name', () => {
    expect(isDone(issue({ status: { statusCategory: { key: 'done' } } }))).toBe(true);
    expect(isDone(issue({ status: { statusCategory: { name: 'Done' } } }))).toBe(true);
    expect(isDone(issue({ status: { statusCategory: { key: 'new' } } }))).toBe(false);
    expect(isDone(issue({}))).toBe(false);
  });

  it('finds who last added the label, newest change first, or else who made the issue', () => {
    const change = (by: string, created: string, from: string | null, to: string | null): RawHistory => ({
      created,
      author: { accountId: by },
      items: [{ field: 'labels', fromString: from, toString: to }],
    });
    const histories = [
      change('a', '2026-12-01T10:00:00.000+0200', '', 'agent-board'),
      change('b', '2026-12-03T10:00:00.000+0200', 'x', 'x agent-board'),
      change('c', '2026-12-04T10:00:00.000+0200', 'agent-board', 'agent-board y'),
      change('d', '2026-12-02T10:00:00.000+0200', null, null),
    ];
    expect(lastLabeller(issue({}, histories))).toBe('b');
    expect(lastLabeller(issue({ creator: { accountId: 'maker' } }))).toBe('maker');
    expect(lastLabeller({ key: 'K', fields: {} })).toBeUndefined();
    expect(
      lastLabeller(
        issue({}, [{ created: '2026-12-01T10:00:00.000Z', items: change('', '', '', 'agent-board').items }]),
      ),
    ).toBeUndefined();
  });

  it('lists everyone who wrote the issue’s text: its creator and each change to its summary or description', () => {
    const by = (accountId: string | undefined, field: string): RawHistory => ({
      created: '2026-12-01T10:00:00.000+0200',
      ...(accountId === undefined ? {} : { author: { accountId } }),
      items: [{ field, fromString: 'a', toString: 'b' }],
    });
    const histories = [by('a', 'summary'), by('b', 'labels'), by('c', 'description'), by(undefined, 'summary')];
    expect(textWriters(issue({ creator: { accountId: 'maker' } }, histories))).toEqual(['maker', 'a', 'c', undefined]);
    expect(textWriters(issue({ creator: { accountId: 'maker' } }))).toEqual(['maker']);
  });

  it('adds an unknown writer when the answer holds no change history or only part of it', () => {
    const me = { creator: { accountId: 'me' } };
    const filler: RawHistory[] = Array.from({ length: 100 }, () => ({
      created: '2026-12-01T00:00:00.000+0000',
      author: { accountId: 'mallory' },
      items: [{ field: 'priority', fromString: 'Low', toString: 'High' }],
    }));
    expect(textWriters({ key: 'K', fields: me })).toEqual(['me', undefined]);
    expect(textWriters({ key: 'K', fields: me, changelog: { histories: [] } })).toEqual(['me', undefined]);
    expect(textWriters({ key: 'K', fields: me, changelog: { histories: filler, total: 150 } })).toEqual([
      'me',
      undefined,
    ]);
    expect(textWriters({ key: 'K', fields: me, changelog: { histories: filler, total: 100 } })).toEqual(['me']);
    expect(textWriters({ key: 'K', fields: {} })).toEqual([undefined, undefined]);
  });

  it('reads a description as text, from Markdown or from a document tree', () => {
    expect(descriptionText('**Fix** it')).toBe('**Fix** it');
    expect(descriptionText(undefined)).toBe('');
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Steps' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'text' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'text', text: 'Two' }] }] },
      ],
    };
    expect(descriptionText(doc)).toBe('Steps\nOne\n\nTwo');
  });

  it('writes a comment as one paragraph with each web address a link', () => {
    expect(commentDocument('See https://pr/1 now')).toEqual({
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See ' },
            { type: 'text', text: 'https://pr/1', marks: [{ type: 'link', attrs: { href: 'https://pr/1' } }] },
            { type: 'text', text: ' now' },
          ],
        },
      ],
    });
  });
});
