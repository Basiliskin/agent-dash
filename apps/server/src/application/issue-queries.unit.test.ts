import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { GetIssueSyncHandler, GetIssueSyncQuery } from './issue-queries.js';

describe(GetIssueSyncHandler.name, () => {
  it('answers with how the issue sync stands', async () => {
    const app = fakeApp();
    app.projects.onModuleInit();
    await app.issueSync.tick();
    expect(new GetIssueSyncQuery()).toBeInstanceOf(GetIssueSyncQuery);
    expect(await new GetIssueSyncHandler(app.issueSync).execute()).toEqual([
      {
        project: 'repo',
        projectId: app.projectStore.list()[0]?.id,
        on: true,
        chain: 'build',
        repo: 'owner/repo',
        lastSyncAt: app.clock.at,
        everyMinutes: expect.any(Number) as unknown,
        problems: [],
        cards: [],
      },
    ]);
  });
});
