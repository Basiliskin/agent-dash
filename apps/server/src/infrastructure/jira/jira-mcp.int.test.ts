import { afterEach, describe, expect, it } from 'vitest';
import { AUTHORIZATION, fakeJiraSite, ME, type FakeJiraSite } from './fake-jira.test.js';
import { McpJiraApi, McpRefusedError, JIRA_TOOLS } from './jira-mcp.js';

let site: FakeJiraSite | undefined;
afterEach(async () => {
  await site?.close();
});

describe(McpJiraApi.name, () => {
  it('calls the MCP server’s tools, passing the site as the cloudId', async () => {
    site = await fakeJiraSite([
      { key: 'SHOP-1', summary: 'A', description: 'a', labels: ['agent-board'], creator: ME },
    ]);
    const api = new McpJiraApi(`${site.url}/mcp`, { Authorization: AUTHORIZATION });
    expect((await api.search('acme.atlassian.net', 'jql')).issues.map((i) => i.key)).toEqual(['SHOP-1']);
    expect(await api.me()).toBe(ME);
    expect(await api.comment('acme.atlassian.net', 'SHOP-1', 'Hi')).toBe('200');
    expect(site.comments).toEqual([{ key: 'SHOP-1', text: 'Hi', via: 'mcp' }]);
  });

  it('rejects with McpRefusedError when the server will not take the token, and tries again next time', async () => {
    site = await fakeJiraSite();
    site.mcpRefuses = true;
    const api = new McpJiraApi(`${site.url}/mcp`, { Authorization: AUTHORIZATION });
    await expect(api.connect()).rejects.toBeInstanceOf(McpRefusedError);
    site.mcpRefuses = false;
    await expect(api.connect()).resolves.toBeDefined();
  });

  it('rejects with McpRefusedError when the server takes the token but offers none of Jira’s tools', async () => {
    site = await fakeJiraSite();
    site.mcpWithoutJira = true;
    const api = new McpJiraApi(`${site.url}/mcp`, { Authorization: AUTHORIZATION });
    await expect(api.connect()).rejects.toThrow(
      `Atlassian's MCP server refused the connection: with this token it offers no ${JIRA_TOOLS.join(', ')}`,
    );
  });
});
