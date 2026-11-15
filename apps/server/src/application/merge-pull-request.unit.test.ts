import { describe, expect, it } from 'vitest';
import { createCard, DomainError } from '../domain/card.js';
import { fakeApp, FakePublisher } from './fakes.test.js';
import { MergePullRequestCommand, MergePullRequestHandler } from './merge-pull-request.js';
import { MergeRefusedError } from './ports.js';

const URL = 'https://github.com/o/r/pull/1';

function approvedCard() {
  const app = fakeApp();
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const made = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  const card = app.cards.save({ card: { ...made, column: 'done', pullRequestUrl: URL }, events: [] });
  const publisher = new FakePublisher();
  return { app, card, publisher, handler: new MergePullRequestHandler(app.cards, publisher) };
}

describe(MergePullRequestHandler.name, () => {
  it('merges the pull request on GitHub, then marks the card merged with its event', async () => {
    const { app, card, publisher, handler } = approvedCard();

    const view = await handler.execute(new MergePullRequestCommand(card.id));

    expect(view.column).toBe('done');
    expect(publisher.merged).toEqual([URL]);
    expect(app.store.get(card.id)?.pullRequestMergedAt).toBeDefined();
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.pull_request_merged', pullRequestUrl: URL });
    await expect(handler.execute(new MergePullRequestCommand(card.id))).rejects.toThrow(DomainError);
    expect(publisher.merged).toHaveLength(1);
  });

  it('records nothing when GitHub refuses, so the user can fix it and merge again', async () => {
    const { app, card, publisher, handler } = approvedCard();
    publisher.mergeRefusal = 'required status checks are failing';

    await expect(handler.execute(new MergePullRequestCommand(card.id))).rejects.toThrow(MergeRefusedError);

    expect(app.store.get(card.id)).not.toHaveProperty('pullRequestMergedAt');
    expect(app.store.history(card.id).map((e) => e.type)).not.toContain('card.pull_request_merged');
  });
});
