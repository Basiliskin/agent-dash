import { afterEach, describe, expect, it } from 'vitest';
import { ToolServerCatalog, type ToolServerFile } from '../../application/tool-server-ports.js';
import { AUTHORIZATION, fakeJiraSite, ME, type FakeJiraSite, type FakeJiraIssue } from './fake-jira.test.js';
import { RestJiraApi } from './jira-api.js';
import { ATLASSIAN_SERVER, JiraIssueTracker, jiraWays, type JiraWays } from './jira-issue-tracker.js';
import { McpJiraApi } from './jira-mcp.js';

const SHOP = { site: 'acme.atlassian.net', key: 'SHOP' };

class Files extends ToolServerCatalog {
  constructor(public files: ToolServerFile[]) {
    super();
  }
  list(): Promise<ToolServerFile[]> {
    return Promise.resolve(this.files);
  }
}

function atlassian(url: string, authorization = AUTHORIZATION): ToolServerFile {
  return {
    name: ATLASSIAN_SERVER,
    server: {
      name: ATLASSIAN_SERVER,
      kind: 'remote',
      type: 'http',
      url,
      headers: { Authorization: authorization },
      tools: ['getJiraIssue'],
      perProject: false,
    },
  };
}

const jiraIssue = (n: number, fields: Partial<FakeJiraIssue> = {}): FakeJiraIssue => ({
  key: `SHOP-${String(n)}`,
  summary: `Issue ${String(n)}`,
  description: `Line one\nLine two`,
  labels: ['agent-board'],
  creator: ME,
  ...fields,
});

/** The ways in, both pointed at the fake site. */
function local(site: FakeJiraSite): JiraWays {
  return {
    mcp: (url, headers) => new McpJiraApi(url, headers),
    rest: (authorization) => new RestJiraApi(authorization, fetch, () => site.url),
  };
}

let site: FakeJiraSite | undefined;
afterEach(async () => {
  await site?.close();
  site = undefined;
});

describe(JiraIssueTracker.name, () => {
  it('reads the labelled issues that are not Done through the MCP server, page by page', async () => {
    site = await fakeJiraSite([
      jiraIssue(1),
      jiraIssue(2, { done: true }),
      jiraIssue(3, { labels: ['other'] }),
      jiraIssue(4),
    ]);
    site.pageSize = 1;
    const jira = new JiraIssueTracker(new Files([atlassian(`${site.url}/mcp`)]), local(site));

    expect(await jira.describe(SHOP)).toBe('SHOP on acme.atlassian.net');
    const issues = await jira.labelled(SHOP);
    expect(issues.map((t) => t.key)).toEqual(['SHOP-1', 'SHOP-4']);
    expect(issues[0]).toEqual({
      number: 1,
      key: 'SHOP-1',
      title: 'Issue 1',
      body: 'Line one\nLine two',
      url: 'https://acme.atlassian.net/browse/SHOP-1',
      labels: ['agent-board'],
    });
    expect(site.searches.map((s) => s.via)).toEqual(['mcp', 'mcp']);
    expect(site.searches[0]?.jql).toBe(
      'project = "SHOP" AND labels = "agent-board" AND statusCategory != Done ORDER BY created ASC',
    );
  });

  it('says whose label counts, an issue’s state, and comments, through the MCP server', async () => {
    const added = (by: string, created: string) => ({
      created,
      author: { accountId: by },
      items: [{ field: 'labels', fromString: '', toString: 'agent-board' }],
    });
    site = await fakeJiraSite([
      jiraIssue(1, { creator: 'someone', histories: [added(ME, '2026-12-01T10:00:00.000+0200')] }),
      jiraIssue(2, {
        histories: [added(ME, '2026-12-01T10:00:00.000+0200'), added('them', '2026-12-02T10:00:00.000+0200')],
      }),
      jiraIssue(3),
      jiraIssue(4, { creator: 'someone' }),
      jiraIssue(5, { done: true, labels: [] }),
      jiraIssue(6, {
        histories: [
          {
            created: '2026-12-02T10:00:00.000+0200',
            author: { accountId: 'them' },
            items: [{ field: 'description', fromString: 'a', toString: 'b' }],
          },
        ],
      }),
      jiraIssue(7, { changeCount: 150 }),
    ]);
    const jira = new JiraIssueTracker(new Files([atlassian(`${site.url}/mcp`)]), local(site));

    const mine = await Promise.all(['SHOP-1', 'SHOP-2', 'SHOP-3', 'SHOP-4'].map((k) => jira.labelledByMe(SHOP, k)));
    expect(mine).toEqual([true, false, true, false]);
    const keys = ['SHOP-1', 'SHOP-2', 'SHOP-3', 'SHOP-6', 'SHOP-7'];
    const written = await Promise.all(keys.map((k) => jira.writtenByMe(SHOP, k)));
    expect(written).toEqual([false, true, true, false, false]);
    expect(await jira.state(SHOP, 'SHOP-5')).toEqual({ open: false, labels: [] });
    expect(await jira.state(SHOP, 'SHOP-1')).toEqual({ open: true, labels: ['agent-board'] });
    expect(await jira.comment(SHOP, 'SHOP-1', 'See https://pr/1')).toBe(
      'https://acme.atlassian.net/browse/SHOP-1?focusedCommentId=200',
    );
    expect(site.comments).toEqual([{ key: 'SHOP-1', text: 'See https://pr/1', via: 'mcp' }]);
    await expect(jira.state(SHOP, 'SHOP-9')).rejects.toThrow("Jira's getJiraIssue failed: No such issue SHOP-9");
    expect(await jira.state(SHOP, 'SHOP-3')).toEqual({ open: true, labels: ['agent-board'] });
  });

  it('reads Jira’s REST API with the same token when the MCP server refuses it, and says so', async () => {
    site = await fakeJiraSite([jiraIssue(1)]);
    site.mcpRefuses = true;
    const jira = new JiraIssueTracker(new Files([atlassian(`${site.url}/mcp`)]), local(site));

    expect(await jira.describe(SHOP)).toMatch(
      /^SHOP on acme\.atlassian\.net \(through Jira's REST API: Atlassian's MCP server refused the connection: /,
    );
    expect((await jira.labelled(SHOP))[0]?.body).toBe('Line one\nLine two');
    expect(await jira.labelledByMe(SHOP, 'SHOP-1')).toBe(true);
    expect(await jira.state(SHOP, 'SHOP-1')).toEqual({ open: true, labels: ['agent-board'] });
    expect(await jira.comment(SHOP, 'SHOP-1', 'See https://pr/1')).toContain('focusedCommentId=100');
    expect(site.comments).toEqual([{ key: 'SHOP-1', text: 'See https://pr/1', via: 'rest' }]);
    expect(site.searches.map((s) => s.via)).toEqual(['rest']);

    const without = await fakeJiraSite([jiraIssue(1)]);
    without.mcpWithoutJira = true;
    const tokenOnly = new JiraIssueTracker(new Files([atlassian(`${without.url}/mcp`)]), local(without));
    expect(await tokenOnly.describe(SHOP)).toContain("through Jira's REST API: Atlassian's MCP server refused");
    expect((await tokenOnly.labelled(SHOP)).map((i) => i.key)).toEqual(['SHOP-1']);
    expect(without.searches.map((s) => s.via)).toEqual(['rest']);
    await without.close();
  });

  it('says why when the token is wrong everywhere, or the file is missing, broken or not at a URL', async () => {
    site = await fakeJiraSite([jiraIssue(1)]);
    const wrong = new JiraIssueTracker(new Files([atlassian(`${site.url}/mcp`, 'Basic nope')]), local(site));
    site.mcpRefuses = true;
    await expect(wrong.labelled(SHOP)).rejects.toThrow('Jira answered 401');

    const files = new Files([]);
    const jira = new JiraIssueTracker(files, jiraWays(fetch));
    await expect(jira.describe(SHOP)).rejects.toThrow('tools/atlassian.json, which does not exist');
    files.files = [{ name: ATLASSIAN_SERVER, problem: 'it is not JSON' }];
    await expect(jira.describe(SHOP)).rejects.toThrow('tools/atlassian.json cannot be used: it is not JSON');
    files.files = [
      {
        name: ATLASSIAN_SERVER,
        server: { name: 'a', kind: 'local', command: 'x', args: [], env: {}, tools: ['t'], perProject: false },
      },
    ];
    await expect(jira.describe(SHOP)).rejects.toThrow('must give the server\'s "url"');
    files.files = [atlassian('http://127.0.0.1:1/mcp', '')];
    const { headers } = (files.files[0] as { server: { headers: Record<string, string> } }).server;
    delete headers['Authorization'];
    await expect(jira.describe(SHOP)).rejects.toThrow("Atlassian's MCP server refused the connection");
  });
});
