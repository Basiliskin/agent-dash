import { describe, expect, it } from 'vitest';
import { readBriefingAnswer, sourceOf } from './briefing-answer.js';

const PR = 'https://github.com/owner/repo/pull/7';
const ISSUE = { key: 'SHOP-12', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-12' };
const answer = (fields: object | string) =>
  `Done.\n<briefing>${typeof fields === 'string' ? fields : JSON.stringify(fields)}</briefing>`;

describe('readBriefingAnswer', () => {
  it('reads the groups, with stable keys, and the actions', () => {
    const read = readBriefingAnswer(
      answer({
        summary: ' Two\nthings ',
        needsYou: [{ key: `${PR}/files?x=1`, title: 'Search', link: 'https://evil.example', note: 'Review it' }],
        fyi: [ISSUE],
        actions: [{ text: 'Review', key: `${PR}/files`, steps: ['Open it', 5, 'Approve'] }, { text: 'Rest' }],
      }),
    );
    expect(read).toEqual({
      summary: 'Two things',
      needsYou: [{ key: PR, link: PR, title: 'Search', note: 'Review it' }],
      fyi: [ISSUE],
      allClear: [],
      actions: [
        { text: 'Review', key: PR, steps: ['Open it', 'Approve'] },
        { text: 'Rest', steps: [] },
      ],
      problems: [],
      read: new Set(['github', 'jira']),
    });
    const keyed = answer({ summary: 'S', actions: [{ text: 'Move it', key: 'SHOP-12' }] });
    expect(readBriefingAnswer(keyed).actions[0]?.key).toBe('SHOP-12');
  });

  it('names what it leaves out, and why', () => {
    const { problems, ...rest } = readBriefingAnswer(
      answer({
        summary: 'S',
        needsYou: [{ title: 'No key' }, { ...ISSUE, link: 'https://evil.example/SHOP-12' }, 'text', null],
        fyi: { ...ISSUE, link: undefined },
        allClear: [
          { ...ISSUE, link: 'https://acme.atlassian.net/browse/SHOP-1' },
          { ...ISSUE, link: 'https://evil.example/browse/SHOP-12' },
          { title: 'Fake', key: 'https://github.com.evil.example/o/r/pull/7' },
        ],
        actions: [
          { steps: [] },
          { text: 'Sign in again', key: 'https://evil.example/login', steps: [] },
          { text: 'Run it', key: 'javascript:alert(1)' },
        ],
      }),
    );
    expect(rest).toMatchObject({ needsYou: [], fyi: [], allClear: [], actions: [] });
    expect(problems.map((p) => p.what)).toEqual([
      'Left out: "No key", because its key is not a Jira issue key, or a pull request or issue URL',
      'Left out: "Cart", because its link does not open that Jira issue',
      'Left out: "Something with no title", because it has no title',
      'Left out: "Something with no title", because it has no title',
      'Left out: "Cart", because its link does not open that Jira issue',
      'Left out: "Cart", because its link does not open that Jira issue',
      'Left out: "Cart", because its link does not open that Jira issue',
      'Left out: "Fake", because its key is not a Jira issue key, or a pull request or issue URL',
      'Left out: "Something with no title", because it does not say what to do',
      'Left out: "Sign in again", because its key is not a Jira issue key, or a pull request or issue URL',
      'Left out: "Run it", because its key is not a Jira issue key, or a pull request or issue URL',
    ]);
  });

  it('reads the sources the agent could not read, whatever the case of their names, and keeps unknown ones', () => {
    const failedSources = [
      { source: 'jira', what: 'It timed out', steps: ['Try later'] },
      { source: ' GitHub ' },
      { source: 'email', what: 'No' },
      'jira',
    ];
    expect(readBriefingAnswer(answer({ summary: 'S', failedSources })).problems).toEqual([
      { source: 'jira', what: 'It timed out', steps: ['Try later'] },
      { source: 'github', what: 'It could not be read', steps: [] },
      { what: 'email: No', steps: [] },
      { what: 'A source with no name: It could not be read', steps: [] },
    ]);
  });

  it('counts a source as read when it gave an item, or only part of it failed', () => {
    const failedSources = [{ source: 'github', partly: true }, { source: 'jira' }, { source: 'email', partly: true }];
    expect(readBriefingAnswer(answer({ summary: 'S', failedSources })).read).toEqual(new Set(['github']));
    expect(readBriefingAnswer(answer({ summary: 'S', failedSources, allClear: [ISSUE] })).read).toEqual(
      new Set(['github', 'jira']),
    );
  });

  it.each([
    ['No briefing here', 'it has no <briefing> object'],
    [answer('{'), 'its <briefing> is not a JSON object'],
    [answer('7'), 'its <briefing> is not a JSON object'],
    [answer({ needsYou: [] }), 'it has no summary'],
  ])('cannot read %j', (text, reason) => {
    expect(() => readBriefingAnswer(text)).toThrow(reason);
  });
});

describe('sourceOf', () => {
  it('tells an item’s source by its key', () => {
    const item = { title: 'x', link: 'x' };
    expect(sourceOf({ ...item, key: 'https://github.com/o/r/issues/7' })).toBe('github');
    expect(sourceOf({ ...item, key: 'SHOP-1' })).toBe('jira');
  });
});
