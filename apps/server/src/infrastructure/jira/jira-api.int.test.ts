import { afterEach, describe, expect, it } from 'vitest';
import { AUTHORIZATION, fakeJiraSite, ME, type FakeJiraSite } from './fake-jira.test.js';
import { RestJiraApi, searchPage, type JiraApi, type SearchPage } from './jira-api.js';

let site: FakeJiraSite | undefined;
afterEach(async () => {
  await site?.close();
});

describe(RestJiraApi.name, () => {
  it('searches page by page, reads an issue with its history, the token’s account, and comments', async () => {
    site = await fakeJiraSite([
      { key: 'SHOP-1', summary: 'A', description: 'a', labels: ['agent-board'], creator: ME },
      { key: 'SHOP-2', summary: 'B', description: 'b', labels: ['agent-board'], creator: ME },
    ]);
    site.pageSize = 1;
    const url = site.url;
    const api: JiraApi = new RestJiraApi(AUTHORIZATION, fetch, () => url);
    const first: SearchPage = await api.search('acme.atlassian.net', 'jql');
    expect(first.issues.map((i) => i.key)).toEqual(['SHOP-1']);
    const second = await api.search('acme.atlassian.net', 'jql', first.next);
    expect(second).toEqual({ issues: [expect.objectContaining({ key: 'SHOP-2' })] });
    expect(await api.issue('acme.atlassian.net', 'SHOP-1')).toMatchObject({
      key: 'SHOP-1',
      changelog: { histories: [] },
    });
    expect(await api.me('acme.atlassian.net')).toBe(ME);
    expect(await api.comment('acme.atlassian.net', 'SHOP-2', 'Hi')).toBe('100');
    await expect(api.issue('acme.atlassian.net', 'SHOP-9')).rejects.toThrow('Jira answered 404');
  });

  it('reaches the site itself over HTTPS by default', async () => {
    const asked: string[] = [];
    const api = new RestJiraApi('Basic x', (input) => {
      asked.push(input as string);
      return Promise.resolve(new Response('{"accountId":"a"}'));
    });
    expect(await api.me('acme.atlassian.net')).toBe('a');
    expect(asked).toEqual(['https://acme.atlassian.net/rest/api/3/myself']);
  });
});

describe('searchPage', () => {
  it('gives the next page’s token only when Jira says this is not the last', () => {
    expect(searchPage({ issues: [], isLast: false, nextPageToken: 't' })).toEqual({ issues: [], next: 't' });
    expect(searchPage({ isLast: true, nextPageToken: 't' })).toEqual({ issues: [] });
    expect(searchPage({ isLast: false })).toEqual({ issues: [] });
  });
});
