// Help through HTTP, with the real wiring: the repo's own articles, and the Getting started checklist ticked by the
// fake `claude` and `gh`, which both answer, and by the cards the test makes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardSummaryView, HelpArticleView, HelpStepView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { HelpController } from './help.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp();
});

afterAll(async () => {
  await booted.app.close();
});

async function done(): Promise<string[]> {
  const steps = (await (await fetch(`${booted.url}/help/getting-started`)).json()) as HelpStepView[];
  return steps.filter((s) => s.done).map((s) => s.id);
}

describe(HelpController.name, () => {
  it('lists the articles in docs/help in contents order, without the README', async () => {
    const articles = (await (await fetch(`${booted.url}/help`)).json()) as HelpArticleView[];
    expect(articles[0]).toMatchObject({ id: 'getting-started', group: 'Get started', pages: ['board'] });
    expect(articles.map((a) => a.id)).toContain('auto');
    expect(articles.map((a) => a.id)).not.toContain('README');
    const orders = articles.map((a) => a.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('ticks the checklist from what it sees, and a card once it is made', async () => {
    expect(await done()).toEqual([
      'claude-code-is-installed-and-logged-in',
      'a-project-is-set-up',
      'github-is-connected-optional',
    ]);
    const made = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'List scripts', goal: 'List the npm scripts', agent: 'builder' }),
    });
    expect(((await made.json()) as CardSummaryView).column).toBe('backlog');
    expect(await done()).toContain('make-your-first-card');
  });
});
