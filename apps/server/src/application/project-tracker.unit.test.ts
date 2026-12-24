import { describe, expect, it } from 'vitest';
import { FakeIssues, FakeJira } from './fakes.test.js';
import { projectTracker } from './project-tracker.js';
import type { Project } from '../domain/project.js';

const project: Project = {
  id: 'p1',
  name: 'shop',
  description: '',
  folder: '/code/shop',
  archived: false,
  issues: { on: true, chain: 'build' },
  toolServers: [],
  toolchains: [],
  buildPerTask: false,
  services: [],
  readyAtOnce: [],
  review: { steps: [], strictness: 'normal' },
};
const jira = { site: 'acme.atlassian.net', key: 'SHOP' };

describe('projectTracker', () => {
  it('follows the repo’s GitHub Issues by number when the project picked no Jira project', async () => {
    const github = new FakeIssues();
    github.writers.add(7);
    const tracker = projectTracker(github, new FakeJira(), project);
    expect(tracker.jira).toBeUndefined();
    expect(await tracker.name()).toBe('owner/code/shop');
    expect(await tracker.trusted({ number: 7, url: 'u' })).toBe(true);
    expect(await tracker.state({ number: 7, url: 'u' })).toEqual({ open: true, labels: ['agent-board'] });
    await tracker.comment({ number: 7, url: 'u' }, 'Hi');
    expect(github.comments).toEqual([{ folder: '/code/shop', issue: 7, body: 'Hi' }]);
    expect(tracker.untrusted).toContain('write access to the repo');
    github.canPush.add('owner');
    const opened = { number: 7, title: 'T', body: '', url: 'u', labels: [] };
    expect(await tracker.textTrusted({ ...opened, author: 'owner' })).toBe(true);
    expect(await tracker.textTrusted({ ...opened, author: 'stranger' })).toBe(false);
    expect(await tracker.textTrusted(opened)).toBe(false);
    expect(tracker.untrustedText).toContain('without write access');
  });

  it('follows the picked Jira project by issue key, making one from the number when a card has none', async () => {
    const issues = new FakeJira();
    issues.mine.add('SHOP-3');
    const tracker = projectTracker(new FakeIssues(), issues, { ...project, issues: { on: true, chain: 'b', jira } });
    expect(tracker.jira).toEqual(jira);
    expect(await tracker.name()).toBe('SHOP on acme.atlassian.net');
    expect(await tracker.labelled()).toEqual([]);
    expect(await tracker.trusted({ number: 3, url: 'u', key: 'SHOP-3' })).toBe(true);
    expect(await tracker.state({ number: 3, url: 'u' })).toEqual({ open: true, labels: ['agent-board'] });
    await tracker.comment({ number: 9, url: 'u' }, 'Hi');
    expect(issues.comments).toEqual([{ project: jira, key: 'SHOP-9', body: 'Hi' }]);
    expect(tracker.untrusted).toContain('the account whose token the board uses');
    issues.writtenByMine.add('SHOP-3');
    const opened = { number: 3, key: 'SHOP-3', title: 'T', body: '', url: 'u', labels: [] };
    expect(await tracker.textTrusted(opened)).toBe(true);
    expect(await tracker.textTrusted({ ...opened, number: 4, key: 'SHOP-4' })).toBe(false);
    expect(tracker.untrustedText).toContain('another account than the board’s');
  });
});
