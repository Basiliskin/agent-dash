import { describe, expect, it } from 'vitest';
import type { ToolServer } from '../tool-server-ports.js';
import { FakeToolServers } from '../fakes.test.js';
import { FakeGitHubLogin } from './routine-fakes.test.js';
import { RoutineSources } from './routine-sources.js';

const atlassian = (tools: string[]): ToolServer => ({
  ...{ name: 'atlassian', kind: 'remote', type: 'http', url: 'https://mcp.example', headers: {} },
  ...{ tools, perProject: false },
});

function setUp() {
  const login = new FakeGitHubLogin();
  const servers = new FakeToolServers();
  return { login, servers, sources: new RoutineSources(login, servers) };
}

describe(RoutineSources.name, () => {
  it('gives only the Jira tools that both the file lists and only read', async () => {
    const { servers, sources } = setUp();
    const tools = ['getJiraIssue', 'editJiraIssue', 'addOrEditJiraIssueComment', 'searchJiraIssuesUsingJql'];
    servers.files = [
      { name: 'other', problem: 'x' },
      { name: 'atlassian', server: atlassian(tools) },
    ];
    const access = await sources.check();
    expect(access.sources).toEqual({ connected: ['github', 'jira'], notConnected: [], failed: [] });
    expect(access.jira?.tools).toEqual(['getJiraIssue', 'searchJiraIssuesUsingJql']);
  });

  it('says a source is not connected when it was never set up', async () => {
    const { login, sources } = setUp();
    login.state = { state: 'not_connected', why: 'gh is not signed in.' };
    const access = await sources.check();
    expect(access).not.toHaveProperty('jira');
    expect(access.sources).toMatchObject({ connected: [], failed: [] });
    expect(access.sources.notConnected.map((p) => p.what)).toEqual([
      'GitHub is not connected: gh is not signed in.',
      'Jira is not connected: there is no tools/atlassian.json.',
    ]);
  });

  it('says a source failed when it is set up and broken', async () => {
    const { login, servers, sources } = setUp();
    login.state = { state: 'failed', why: 'token expired' };
    servers.files = [{ name: 'atlassian', problem: 'it is not JSON' }];
    expect((await sources.check()).sources.failed.map((p) => p.what)).toEqual([
      'GitHub could not be read: token expired',
      'Jira could not be read: tools/atlassian.json has a problem: it is not JSON',
    ]);
    servers.files = [{ name: 'atlassian', server: atlassian(['editJiraIssue']) }];
    const access = await sources.check();
    expect(access).not.toHaveProperty('jira');
    expect(access.sources.failed[1]?.what).toContain('lists no Jira tool that only reads');
  });
});
