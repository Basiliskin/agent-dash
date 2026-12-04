import { describe, expect, it } from 'vitest';
import type { IssueSyncView, MadeCardView, ScheduleView, WebhookView } from '@agent-board/events';
import {
  KINDS,
  changedIssueSettings,
  OUTCOME_LABEL,
  formatRunTime,
  issueSyncLine,
  makesText,
  outcome,
  pickedSource,
  place,
  keepsSource,
  sources,
  span,
  timeline,
  webhookCall,
} from './schedules';

// Local times, so the tests read the same in every time zone. November 16, 2026 is a Monday.
const local = (day: number, hour: number, minute: number): string =>
  new Date(2026, 10, day, hour, minute).toISOString();

describe('formatRunTime', () => {
  it('shows the weekday, date, month and time in the viewer’s clock', () => {
    expect(formatRunTime(local(16, 9, 5))).toBe('Mon 16 Nov, 09:05');
    expect(formatRunTime(local(22, 18, 30))).toBe('Sun 22 Nov, 18:30');
  });
});

describe('webhooks', () => {
  it('says what a call makes and how a program calls it, naming the secret’s variable', () => {
    const view: WebhookView = {
      name: 'build-failed',
      title: 'Build failed',
      goal: 'Find why',
      work: 'general',
      agent: 'investigator',
      cards: [],
    };
    expect(makesText(view)).toBe('“Build failed”, investigator, no repo');
    expect(webhookCall({ ...view, secretEnv: 'BUILD_HOOK_SECRET' }, 'http://localhost:4311')).toBe(
      'curl -X POST -H "x-agent-board-secret: $BUILD_HOOK_SECRET" http://localhost:4311/webhooks/build-failed',
    );
    expect(webhookCall(view, 'http://s')).toContain('<secret>');
    expect(webhookCall({ ...view, secret: 'k3pt' }, 'http://s')).toContain('x-agent-board-secret: k3pt"');
    expect(makesText({ title: 'Tidy', work: 'repo' })).toBe('“Tidy”, builder, this repo');
    expect(makesText({ title: 'Tidy', work: 'repo', template: 'build' })).toBe('“Tidy”, template build, this repo');
    expect(makesText({ title: 'Tidy', work: 'repo', project: 'shop' })).toBe('“Tidy”, builder, project shop');
    expect(makesText({ title: 'Tidy', work: 'general', project: 'shop' })).toBe(
      '“Tidy”, builder, no repo, project shop',
    );
  });
});

const made: MadeCardView = { cardId: 'c1', title: 'Check deps', at: local(15, 2, 0), column: 'done', failed: false };
const schedule: ScheduleView = {
  name: 'nightly',
  cron: '0 2 * * *',
  title: 'Check deps',
  goal: 'List outdated packages',
  work: 'repo',
  agent: 'investigator',
  nextRuns: [local(17, 2, 0)],
  cards: [made],
};
const webhook: WebhookView = {
  name: 'build-failed',
  title: 'Build failed',
  goal: 'Find why',
  work: 'repo',
  secretEnv: 'S',
  cards: [],
};
const issues: IssueSyncView = { everyMinutes: 5, problems: [], cards: [] };

describe('keepsSource', () => {
  it('keeps a source of the picked project, by name in any case, and every source with no project picked', () => {
    const [nightly, hook, sync] = sources(
      [{ ...schedule, project: 'Shop' }],
      [webhook],
      [{ ...issues, project: 'docs', projectId: 'p2' }],
      'http://s',
    );
    expect(nightly?.project).toBe('Shop');
    expect(hook?.project).toBeUndefined();
    expect(sync?.project).toBe('docs');
    expect([nightly, hook, sync].filter((s) => s !== undefined && keepsSource(s, 'shop'))).toEqual([nightly]);
    expect([nightly, hook, sync].every((s) => s !== undefined && keepsSource(s, undefined))).toBe(true);
  });
});

describe('sources', () => {
  it('lists schedules, webhooks and the issue sync, saying when each makes a card', () => {
    const [nightly, hook, sync] = sources([schedule], [webhook], [issues], 'http://s');
    expect(nightly).toEqual({
      kind: 'schedule',
      key: 'schedule:nightly',
      name: 'nightly',
      when: 'Every day at 02:00',
      cron: '0 2 * * *',
      makes: '“Check deps”, investigator, this repo',
      nextRuns: [local(17, 2, 0)],
      problems: [],
      cards: [made],
      form: expect.objectContaining({ kind: 'schedule', name: 'nightly', cron: '0 2 * * *' }) as unknown,
    });
    expect(hook).toMatchObject({
      key: 'webhook:build-failed',
      when: 'When a program calls it',
      nextRuns: [],
      form: { kind: 'webhook', name: 'build-failed' },
      ownSecret: false,
    });
    expect(hook?.detail).toContain('http://s/webhooks/build-failed');
    expect(sync).toMatchObject({ key: 'issues', name: 'Issues', when: 'Every 5 minutes', problems: [] });
    expect(sync?.detail).toBeUndefined();
  });

  it('shows the cron itself when it cannot say it in words, and marks a file it cannot read', () => {
    const odd = { ...schedule, cron: '0 9 * 1 *' };
    const broken = { ...schedule, name: 'broken', cron: '', title: '', problem: 'needs "cron"' };
    const [first, second] = sources([odd, broken], [], [issues], 'http://s');
    expect(first).toMatchObject({
      name: 'broken',
      when: 'Cannot read',
      makes: '',
      problems: [{ text: 'needs "cron"' }],
    });
    expect(first?.cron).toBeUndefined();
    expect(second?.when).toBe('0 9 * 1 *');
  });

  it('puts those with a problem first, and lists each of the issue sync’s', () => {
    const unset: WebhookView = {
      name: 'unset',
      title: '',
      goal: '',
      work: 'repo',
      cards: [],
      problem: 'secret not set',
    };
    const failing: IssueSyncView = {
      ...issues,
      project: 'shop',
      repo: 'o/r',
      lastSyncAt: local(16, 9, 5),
      error: 'no GitHub origin',
      problems: [{ number: 4, title: 'Dark mode', url: 'u4', problem: 'comment failed' }],
    };
    const all = sources([schedule], [webhook, unset], [failing], 'http://s');
    expect(all.map((s) => s.key)).toEqual(['webhook:unset', 'issues:shop', 'schedule:nightly', 'webhook:build-failed']);
    expect(all[0]).toMatchObject({ when: 'Refuses calls', ownSecret: true });
    expect(all[0]?.detail).toBeUndefined();
    expect(all[1]).toMatchObject({
      name: 'shop',
      makes:
        'a card for each new issue labelled agent-board, build unless a second label picks the chain, project shop',
      when: 'Every 5 minutes',
      problems: [{ text: 'no GitHub origin' }, { text: '#4 Dark mode: comment failed', url: 'u4' }],
      detail: 'Issues labelled agent-board on o/r, last read Mon 16 Nov, 09:05',
    });
  });

  it('says Off for an issue sync that is turned off, which is not a problem', () => {
    const [sync] = sources([], [], [{ ...issues, everyMinutes: 0, error: 'Issue sync is off' }], 'http://s');
    expect(sync).toMatchObject({ when: 'Off', problems: [] });
  });

  it('gives a project’s issue sync its settings, and says Off while the project’s is off', () => {
    const shop = { ...issues, project: 'shop', projectId: 'p1', on: false, chain: 'build-check', error: 'gh failed' };
    const [sync] = sources([], [], [shop], 'http://s');
    expect(sync).toMatchObject({ when: 'Off for this project', problems: [], sync: { projectId: 'p1', on: false } });
    expect(sync?.makes).toContain('build-check unless');
    const [on] = sources([], [], [{ ...shop, on: true }], 'http://s');
    expect(on).toMatchObject({ when: 'Every 5 minutes', sync: { on: true, chain: 'build-check' } });
  });

  it('shows a project following Jira with its issues, and one following nothing with why', () => {
    const jira = { site: 'acme.atlassian.net', key: 'SHOP' };
    const followed: IssueSyncView = {
      ...issues,
      project: 'shop',
      projectId: 'p1',
      jira,
      repo: 'SHOP on acme.atlassian.net',
      problems: [{ number: 4, key: 'SHOP-4', title: 'Fix', url: 'u', problem: 'not yours' }],
    };
    const [sync] = sources([], [], [followed], 'http://s');
    expect(sync).toMatchObject({
      sync: { projectId: 'p1', jira },
      problems: [{ text: 'SHOP-4 Fix: not yours', url: 'u' }],
    });
    expect(sync?.makes).toContain('Jira issue labelled agent-board in project SHOP');
    const [none] = sources([], [], [{ ...issues, project: 'docs', projectId: 'p2', untracked: true }], 'http://s');
    expect(none).toMatchObject({
      when: 'Not followed',
      detail: expect.stringContaining('Pick a Jira project') as unknown,
    });
  });

  it('opens on the first, or the one picked while it is still there', () => {
    const all = sources([schedule], [webhook], [issues], 'http://s');
    expect(pickedSource(all, undefined)?.key).toBe('schedule:nightly');
    expect(pickedSource(all, 'issues')?.key).toBe('issues');
    expect(pickedSource(all, 'gone')?.key).toBe('schedule:nightly');
    expect(KINDS.map((k) => k.kind)).toEqual(['schedule', 'webhook', 'issues']);
    for (const { example } of KINDS) if (example !== undefined) expect(JSON.parse(example)).toHaveProperty('title');
    expect(KINDS.map((k) => k.example === undefined)).toEqual([false, false, true]);
  });
});

describe('changedIssueSettings', () => {
  it('gives the settings to save, with the Jira project when one is picked, or nothing when unchanged', () => {
    const saved = { projectId: 'p1', on: true, chain: 'build' };
    const jira = { site: 'acme.atlassian.net', key: 'SHOP' };
    expect(changedIssueSettings(saved, { on: true, chain: 'build' })).toBeUndefined();
    expect(changedIssueSettings(saved, { on: true, chain: 'build', jira })).toEqual({ on: true, chain: 'build', jira });
    expect(changedIssueSettings({ ...saved, jira }, { on: true, chain: 'build' })).toEqual({
      on: true,
      chain: 'build',
    });
    expect(changedIssueSettings({ ...saved, jira }, { on: true, chain: 'build', jira })).toBeUndefined();
  });
});

describe('issueSyncLine', () => {
  it('says which repo was read and when, or that it has not run yet', () => {
    expect(issueSyncLine({ ...issues, repo: 'o/r' })).toBe('Not synced yet');
    expect(issueSyncLine(issues)).toBe('Not synced yet');
    const read = { ...issues, repo: 'SHOP on acme.atlassian.net', lastSyncAt: '2026-11-16T09:05:00.000Z' };
    expect(issueSyncLine({ ...read, jira: { site: 'acme.atlassian.net', key: 'SHOP' } })).toMatch(
      /^Jira issues labelled agent-board in SHOP on acme\.atlassian\.net, last read /,
    );
  });
});

describe('outcome', () => {
  it('says how a card went: failed, in review, running, done, or still waiting to start', () => {
    expect(outcome({ column: 'needs_review', failed: true })).toBe('failed');
    expect(outcome({ column: 'needs_review', failed: false })).toBe('review');
    expect(outcome({ column: 'running', failed: false })).toBe('running');
    expect(outcome({ column: 'done', failed: false })).toBe('done');
    expect(outcome({ column: 'ready', failed: false })).toBe('waiting');
    expect(OUTCOME_LABEL.review).toBe('Needs review');
  });
});

describe('span', () => {
  it('says a time from now in minutes, hours or days', () => {
    expect(span(10_000)).toBe('1m');
    expect(span(-25 * 60_000)).toBe('25m');
    expect(span(5 * 3_600_000)).toBe('5h');
    expect(span(72 * 3_600_000)).toBe('3d');
  });
});

describe('timeline', () => {
  it('runs from two days before today to a week after, a mark at the start of each day', () => {
    const line = timeline(new Date(2026, 10, 16, 15, 30));
    expect(line.start).toBe(new Date(2026, 10, 14).getTime());
    expect(line.end).toBe(new Date(2026, 10, 24).getTime());
    expect(line.days[0]).toEqual({ label: 'Sat 14', percent: 0 });
    expect(line.days[2]).toEqual({ label: 'Mon 16', percent: 20 });
    expect(line.days).toHaveLength(10);
  });

  it('places a time on it, or nowhere when it falls outside', () => {
    const line = timeline(new Date(2026, 10, 16, 15, 30));
    expect(place(local(19, 0, 0), line)).toBe(50);
    expect(place(local(10, 0, 0), line)).toBeUndefined();
    expect(place(local(25, 0, 0), line)).toBeUndefined();
  });
});
