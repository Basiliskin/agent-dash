import { describe, expect, it } from 'vitest';
import type { Briefing } from '@agent-board/events';
import {
  availableSources,
  briefingOf,
  cutOffBriefing,
  SOURCE_NAMES,
  type BriefingSession,
  type SourceCheck,
} from './briefing.js';

const routine = { name: 'morning', costLimitUsd: 1 };
const start = { briefingId: 'b1', title: 'Morning', startedAt: 'T1', dueAt: 'T0' };
const github = { source: 'github' as const, what: 'GitHub is down', steps: [] };
const jira = { source: 'jira' as const, what: 'Jira is down', steps: ['Fix it'] };
const both: SourceCheck = { connected: ['github', 'jira'], notConnected: [], failed: [] };
const justGitHub: SourceCheck = { ...both, connected: ['github'] };

function answered(fields: object = {}, failed: Extract<BriefingSession, { kind: 'answered' }>['failed'] = []) {
  const text = `<briefing>${JSON.stringify({ summary: 'Fine', ...fields })}</briefing>`;
  return { kind: 'answered' as const, text, failed, costUsd: 0.2 };
}

describe('briefingOf', () => {
  it('makes a complete briefing, saying which source is not connected', () => {
    const sources = { ...justGitHub, notConnected: [jira] };
    expect(briefingOf(routine, start, { sources, session: answered() }, 'T2')).toEqual({
      ...{ id: 'b1', routine: 'morning', title: 'Morning', startedAt: 'T1', dueAt: 'T0', madeAt: 'T2' },
      ...{ status: 'complete', summary: 'Fine', needsYou: [], fyi: [], allClear: [], actions: [] },
      ...{ notConnected: [jira], problems: [], costUsd: 0.2 },
    });
    expect(SOURCE_NAMES.jira).toBe('Jira');
  });

  it('stays Complete when the agent also names a source that is not connected', () => {
    const sources = { ...justGitHub, notConnected: [jira] };
    const session = answered({ failedSources: [{ source: 'Jira', what: 'not available', steps: [] }] });
    expect(briefingOf(routine, start, { sources, session }, 'T2')).toMatchObject({
      status: 'complete',
      notConnected: [jira],
      problems: [],
    });
  });

  it('is not Complete when the agent names a failed source in its own way', () => {
    const status = (source: string, sources: SourceCheck) => {
      const session = answered({ failedSources: [{ source, what: '401 bad credentials' }] });
      return briefingOf(routine, start, { sources, session }, 'T2').status;
    };
    expect(status('GitHub', both)).toBe('partial');
    expect(status('GitHub', justGitHub)).toBe('failed');
    expect(status('GitHub API', { ...justGitHub, notConnected: [jira] })).toBe('partial');
  });

  it('tags items against the previous briefing, and puts the counts before the summary', () => {
    const pull = { key: 'https://github.com/o/r/pull/7', title: 'Review' };
    const issue = { key: 'SHOP-1', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-1' };
    const make = (sources: SourceCheck, session: BriefingSession, previous?: Briefing) =>
      briefingOf(routine, start, { sources, session, ...(previous && { previous }) }, '2026-11-16T09:00:00.000Z');
    const first = make(both, answered({ needsYou: [pull, issue] }));
    expect(first.summary).toBe('2 new. Fine');
    expect(make(both, answered({ needsYou: [pull] }), first)).toMatchObject({
      summary: '1 resolved, 1 still waiting. Fine',
      allClear: [{ key: 'SHOP-1', change: { kind: 'resolved' } }],
    });
    // Not resolved, as nobody looked: Jira broke, was disconnected, or something was left out.
    const unread = (sources: SourceCheck, session: BriefingSession) => make(sources, session, first).summary;
    const notChecked = '1 still waiting, 1 not checked. Fine';
    expect(unread(both, answered({ needsYou: [pull] }, [jira]))).toBe(notChecked);
    expect(unread({ ...justGitHub, notConnected: [jira] }, answered({ needsYou: [pull] }))).toBe(notChecked);
    expect(unread(both, answered({ needsYou: [pull, { title: 'x' }] }))).toBe(notChecked);
  });

  it.each<[string, SourceCheck, (typeof jira)[], string]>([
    ['failed before the session', { ...justGitHub, failed: [jira] }, [], 'partial'],
    ['failed in the session', both, [jira], 'partial'],
    ['is not connected', { ...justGitHub, notConnected: [jira] }, [], 'complete'],
  ])('ignores what the agent says of items whose source %s, and keeps their age', (_, sources, failed, status) => {
    const pull = { key: 'https://github.com/o/r/pull/7', title: 'Review' };
    const issue = { key: 'SHOP-1', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-1' };
    const other = { ...issue, key: 'SHOP-2', link: 'https://acme.atlassian.net/browse/SHOP-2' };
    const make = (day: number, from: SourceCheck, session: BriefingSession, previous?: Briefing) =>
      briefingOf(
        routine,
        start,
        { sources: from, session, ...(previous && { previous }) },
        new Date(2026, 10, day, 9).toISOString(),
      );
    const first = make(16, both, answered({ needsYou: [issue] }));
    for (const group of ['needsYou', 'fyi', 'allClear']) {
      const guess = answered({ actions: [{ text: 'Look' }], [group]: [pull, issue, other] }, failed);
      const second = make(17, sources, guess, first);
      expect(second).toMatchObject({ status, summary: '1 new, 1 not checked. Fine', actions: [{ text: 'Look' }] });
      expect([...second.needsYou, ...second.fyi, ...second.allClear].map((i) => i.key)).toEqual([pull.key]);
      expect(second.notChecked).toEqual([{ ...issue, since: first.madeAt }]);
      const third = make(18, both, answered({ needsYou: [issue] }), second);
      expect(third.needsYou[0]?.change).toEqual({ kind: 'still_open', days: 2 });
    }
  });

  it('keeps tagging the items the agent lists from a source it read in part', () => {
    const issue = { key: 'SHOP-1', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-1' };
    const at = '2026-11-16T09:00:00.000Z';
    const previous = briefingOf(routine, start, { sources: both, session: answered({ needsYou: [issue] }) }, at);
    const failedSources = [{ source: 'jira', what: 'Project X is hidden', partly: true }];
    const session = answered({ allClear: [issue], failedSources });
    const now = briefingOf(routine, start, { sources: both, session, previous }, at);
    expect(now.allClear[0]?.change).toEqual({ kind: 'resolved' });
  });

  it('is Partial when one source failed, told once, or something was left out', () => {
    const session = answered({ failedSources: [{ source: 'jira', what: 'No tools' }] }, [jira]);
    expect(briefingOf(routine, start, { sources: both, session }, 'T2')).toMatchObject({
      status: 'partial',
      problems: [jira],
    });
    const sources = { ...justGitHub, failed: [jira] };
    expect(briefingOf(routine, start, { sources, session: answered() }, 'T2').status).toBe('partial');
    const bad = answered({ fyi: [{ title: 'x' }, { title: 'y' }] });
    const partial = briefingOf(routine, start, { sources: both, session: bad }, 'T2');
    expect(partial.status).toBe('partial');
    expect(partial.problems).toHaveLength(2);
  });

  it('is Partial, with every error told, when the rest of the only source was read', () => {
    const failedSources = [
      { source: 'github', what: 'repo o/x not found' },
      { source: 'github', what: 'repo o/y forbidden' },
    ];
    const needsYou = [{ key: 'https://github.com/o/r/pull/7', title: 'Review' }];
    const briefing = (fields: object) =>
      briefingOf(routine, start, { sources: justGitHub, session: answered(fields) }, 'T2');
    const partial = briefing({ needsYou, failedSources });
    expect(partial.status).toBe('partial');
    expect(partial.problems.map((p) => p.what)).toEqual(['repo o/x not found', 'repo o/y forbidden']);
    expect(partial).not.toHaveProperty('read');
    // The repos that could be read held nothing to tell.
    expect(briefing({ failedSources: failedSources.map((f) => ({ ...f, partly: true })) }).status).toBe('partial');
    expect(briefing({ failedSources }).status).toBe('failed');
  });

  it('is Failed when every connected source failed', () => {
    const session = answered({}, [github, jira]);
    expect(briefingOf(routine, start, { sources: both, session }, 'T2').status).toBe('failed');
  });

  it('says what went wrong as the summary of a Failed briefing, whatever the agent said', () => {
    const summaryOf = (sources: SourceCheck, session: BriefingSession) => {
      const { status, summary } = briefingOf(routine, start, { sources, session }, 'T2');
      return { status, summary };
    };
    const summary = 'All clear, nothing waiting';
    // The agent reports it: only each source's first error, on one line.
    const failedSources = [
      { source: 'github', what: 'HTTP 401\nbad credentials' },
      { source: 'github', what: 'HTTP 403' },
      { source: 'Slack', what: 'no such tool' },
    ];
    expect(summaryOf(justGitHub, answered({ summary, failedSources }))).toEqual({
      status: 'failed',
      summary: 'GitHub could not be read: HTTP 401 bad credentials',
    });
    // The source's tools never connected.
    expect(summaryOf(justGitHub, answered({ summary }, [github]))).toEqual({
      status: 'failed',
      summary: 'GitHub is down',
    });
    // One source broken before the session, the other in it.
    expect(summaryOf({ ...justGitHub, failed: [jira] }, answered({ summary }, [github])).summary).toBe(
      'Jira is down GitHub is down',
    );
  });

  it('is Failed, with steps, when no source could be read at all', () => {
    const none = { connected: [], notConnected: [github, jira], failed: [] };
    expect(briefingOf(routine, start, { sources: none }, 'T2')).toMatchObject({
      status: 'failed',
      summary: 'No account is connected, so there was nothing to read.',
      notConnected: [github, jira],
    });
    const broken = briefingOf(routine, start, { sources: { ...none, failed: [jira] } }, 'T2');
    expect(broken.problems.map((p) => p.what)).toEqual(['No connected account could be read.', 'Jira is down']);
    expect(broken).not.toHaveProperty('costUsd');
  });

  it('is Failed when the answer cannot be read, and still carries the cost', () => {
    const session = { ...answered(), text: 'Sorry' };
    expect(briefingOf(routine, start, { sources: both, session }, 'T2')).toMatchObject({
      status: 'failed',
      costUsd: 0.2,
      summary: "The agent's answer did not follow the briefing layout: it has no <briefing> object.",
    });
  });

  it.each([
    ['cost_limit', 'It reached its cost limit of $1 before it finished.'],
    ['turn_limit', 'It took too many turns, so it was stopped before it finished.'],
    ['time_limit', 'It took too long, so it was stopped before it finished.'],
    ['not_started', 'Claude Code could not be started: why'],
    ['error', 'Claude Code stopped with an error: why'],
  ] as const)('says in plain words why a session failed: %s', (reason, summary) => {
    const session = { kind: 'failed', reason, message: 'why' } as const;
    const briefing = briefingOf(routine, start, { sources: both, session }, 'T2');
    expect(briefing).toMatchObject({ status: 'failed', summary });
    expect(briefing.problems[0]?.steps.at(-1)).toBe('Press Run now to try again.');
    expect(briefing).not.toHaveProperty('costUsd');
  });
});

describe('availableSources', () => {
  it('is the connected sources that did not fail, before the session or in it', () => {
    expect([...availableSources(both)]).toEqual(['github', 'jira']);
    expect([...availableSources({ ...justGitHub, notConnected: [jira] })]).toEqual(['github']);
    expect([...availableSources({ ...both, failed: [jira] })]).toEqual(['github']);
    expect([...availableSources(both, [github])]).toEqual(['jira']);
  });
});

describe('cutOffBriefing', () => {
  it('is Failed, and says to run it again', () => {
    const briefing = cutOffBriefing('morning', start, 'T2');
    expect(briefing).toMatchObject({ id: 'b1', routine: 'morning', status: 'failed', dueAt: 'T0' });
    expect(briefing.problems[0]?.steps[0]).toContain('Run now');
  });
});
