import { describe, expect, it, vi } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import { createCard, DomainError, type Card } from '../domain/card.js';
import { archiveProject } from '../domain/project.js';
import { fakeApp, FakePublisher } from './fakes.test.js';
import { MergePullRequestCommand, MergePullRequestHandler } from './merge-pull-request.js';
import { MergeRefusedError } from './ports.js';

const URL = 'https://github.com/o/r/pull/1';

function setup() {
  const app = fakeApp();
  const publisher = new FakePublisher();
  const handler = new MergePullRequestHandler(app.cards, publisher, app.chains, app.projectStore);
  return { app, publisher, handler };
}

/** A Done card whose pull request is open, with no project unless `fields` gives one. */
function approvedCard(app: ReturnType<typeof setup>['app'], fields: Partial<Card> = {}): Card {
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const made = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  const done: Card = { ...made, column: 'done', pullRequestUrl: URL, ...fields };
  return app.cards.save({ card: done, events: [] });
}

const rulesChecks = (app: ReturnType<typeof setup>['app']) => app.cards.all().filter((c) => c.rulesCheck);

/** Why the card's merge made no rule check card. */
function skipped(app: ReturnType<typeof setup>['app'], card: Card): string | undefined {
  const event: BoardEvent | undefined = app.store.history(card.id).at(-1);
  if (event?.type !== 'card.pull_request_merged' || event.rulesCheck === undefined) return undefined;
  return 'skipped' in event.rulesCheck ? event.rulesCheck.skipped : undefined;
}

describe(MergePullRequestHandler.name, () => {
  it('merges the pull request on GitHub, then marks the card merged with its event', async () => {
    const { app, publisher, handler } = setup();
    const card = approvedCard(app);

    const view = await handler.execute(new MergePullRequestCommand(card.id));

    expect(view.column).toBe('done');
    expect(publisher.merged).toEqual([URL]);
    expect(app.store.get(card.id)?.pullRequestMergedAt).toBeDefined();
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.pull_request_merged', pullRequestUrl: URL });
    await expect(handler.execute(new MergePullRequestCommand(card.id))).rejects.toThrow(DomainError);
    expect(publisher.merged).toHaveLength(1);
  });

  it('records nothing when GitHub refuses, so the user can fix it and merge again', async () => {
    const { app, publisher, handler } = setup();
    const card = approvedCard(app);
    publisher.mergeRefusal = 'required status checks are failing';

    await expect(handler.execute(new MergePullRequestCommand(card.id))).rejects.toThrow(MergeRefusedError);

    expect(app.store.get(card.id)).not.toHaveProperty('pullRequestMergedAt');
    expect(app.store.history(card.id).map((e) => e.type)).not.toContain('card.pull_request_merged');
    expect(rulesChecks(app)).toEqual([]);
  });

  it('makes a rule check card in Backlog with the build chain, then adds the next merge to it', async () => {
    const { app, handler } = setup();
    const first = approvedCard(app);
    const second = approvedCard(app);

    await handler.execute(new MergePullRequestCommand(first.id));
    await handler.execute(new MergePullRequestCommand(second.id));

    const [check, ...more] = rulesChecks(app);
    expect(more).toEqual([]);
    expect(check?.column).toBe('backlog');
    expect(check?.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(check?.rulesCheck?.merged.map((m) => m.cardId)).toEqual([first.id, second.id]);
    expect(app.store.history(check?.id ?? '').map((e) => e.type)).toEqual([
      'card.created',
      'card.rules_check_extended',
    ]);
    expect(app.store.history(second.id).at(-1)).toMatchObject({ rulesCheck: { cardId: check?.id } });
  });

  it('records why a merge makes no rule check card', async () => {
    const { app, publisher, handler } = setup();
    const card = approvedCard(app);
    publisher.mergedFiles = ['docs/spec.md'];

    await handler.execute(new MergePullRequestCommand(card.id));

    expect(rulesChecks(app)).toEqual([]);
    expect(skipped(app, card)).toBe('It changed only Markdown files');
  });

  it('makes no card in an archived project', async () => {
    const { app, handler } = setup();
    const project = await app.projects.create({ name: 'agent-dash', description: '', folder: '/repo' });
    app.projectStore.save(archiveProject(project, true, app.cards.context()));
    const card = approvedCard(app, { projectId: project.id });

    await handler.execute(new MergePullRequestCommand(card.id));

    expect(rulesChecks(app)).toEqual([]);
    expect(skipped(app, card)).toBe('Project agent-dash is archived');
  });

  it('says why when reading the build chain fails with something other than an Error', async () => {
    const { app, handler } = setup();
    vi.spyOn(app.chains, 'tasks').mockRejectedValue('disk gone');
    const card = approvedCard(app);

    await handler.execute(new MergePullRequestCommand(card.id));

    expect(skipped(app, card)).toBe('The build chain could not be read: disk gone');
  });

  it('still records the merge when the build chain cannot be read, and says why no card was made', async () => {
    const { app, handler } = setup();
    app.templates.templates.length = 0;
    const card = approvedCard(app);

    await handler.execute(new MergePullRequestCommand(card.id));

    expect(app.store.get(card.id)?.pullRequestMergedAt).toBeDefined();
    expect(rulesChecks(app)).toEqual([]);
    expect(skipped(app, card)).toMatch(/^The build chain could not be read: /);
  });
});
