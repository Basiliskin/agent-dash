import { describe, expect, it } from 'vitest';
import { BUILD, context, finished, HANDOFF, runningCard } from './fixtures.test.js';
import { createProject, setProjectReview, setProjectServices } from './project.js';
import {
  applySettings,
  proposesSettings,
  readProjectSettings,
  settingsChoices,
  settingsInstructions,
  settingsToApply,
} from './project-setup.js';

const SETTINGS =
  '## Project settings\n- Toolchains: rust, `python-uv`\n- Services: mysql, `redis`\n- **Review steps:** reviewer\n- Strictness: Strict';
const CHOICES = {
  toolchains: ['rust', 'python-uv'],
  services: ['mysql', 'redis'],
  reviewers: ['reviewer', 'security-reviewer'],
};

describe('readProjectSettings', () => {
  it('reads the four lines, with none for an empty list and no strictness when it is not one', () => {
    expect(readProjectSettings(SETTINGS)).toEqual({
      toolchains: ['rust', 'python-uv'],
      services: ['mysql', 'redis'],
      reviewSteps: ['reviewer'],
      strictness: 'strict',
    });
    expect(readProjectSettings('Toolchains: none\nStrictness: very')).toEqual({ toolchains: [], reviewSteps: [] });
    expect(readProjectSettings('Services: none')).toEqual({ toolchains: [], services: [], reviewSteps: [] });
    expect(readProjectSettings('Nothing to set')).toBeUndefined();
    const remark = 'Toolchains: rust (the UI also needs Node 24 and npm, which isn’t in the known list)';
    expect(readProjectSettings(`${remark}\nReview steps: reviewer (first), security-reviewer (unclosed`)).toEqual({
      toolchains: ['rust'],
      reviewSteps: ['reviewer', 'security-reviewer'],
    });
  });
});

describe('settingsToApply and proposesSettings', () => {
  const plain = (resultText: string) => finished(finished(runningCard(BUILD)), `${HANDOFF}\n${resultText}`);
  const setUp = (resultText: string) => ({ ...plain(resultText), setsUpProject: true as const, projectId: 'p1' });

  it('applies what the last task of a card that sets up its project proposed', () => {
    const card = setUp(SETTINGS);
    const [first, last] = card.tasks;
    expect(settingsToApply(card)?.toolchains).toEqual(['rust', 'python-uv']);
    expect(last && proposesSettings(card, last)).toBe(true);
    expect(first && proposesSettings(card, first)).toBe(false);
  });

  it('applies nothing for any other card, or before the last task is done', () => {
    const card = setUp(SETTINGS);
    const other = { ...plain(SETTINGS), projectId: 'p1' };
    expect(settingsToApply(other)).toBeUndefined();
    expect(card.tasks.some((task) => proposesSettings(other, task))).toBe(false);
    expect(settingsToApply({ ...plain(SETTINGS), setsUpProject: true })).toBeUndefined();
    expect(settingsToApply({ ...runningCard(BUILD), setsUpProject: true, projectId: 'p1' })).toBeUndefined();
    expect(settingsToApply(setUp(''))).toBeUndefined();
  });
});

describe('settingsInstructions', () => {
  it('names what the task may pick from, or that there is none yet', () => {
    const lines = settingsInstructions(CHOICES).join('\n');
    expect(lines).toContain('add a `## Project settings` section');
    expect(lines).toContain('Known: rust, python-uv');
    expect(lines).toContain('- Services:');
    expect(lines).toContain('`DB_CONNECTION` in `.env.example`');
    expect(lines).toContain('Known: mysql, redis');
    expect(lines).toContain('Write names only');
    expect(lines).toContain('Known: reviewer, security-reviewer');
    expect(settingsInstructions({ toolchains: [], services: [], reviewers: [] }).join('\n')).toContain(
      'Known: none yet',
    );
  });
});

describe('settingsChoices', () => {
  it('offers every toolchain and service, and only the agents that review', () => {
    const agents = [{ name: 'builder' }, { name: 'reviewer', reviews: true }];
    expect(settingsChoices(agents, ['rust'], ['mysql'])).toEqual({
      toolchains: ['rust'],
      services: ['mysql'],
      reviewers: ['reviewer'],
    });
  });
});

describe('applySettings', () => {
  const { project } = createProject({ name: 'shop', description: '', folder: '/shop' }, context());
  const proposed = {
    toolchains: ['rust'],
    services: ['redis', 'mysql'],
    reviewSteps: ['reviewer'],
    strictness: 'strict' as const,
  };

  it('sets the toolchains, the services, then the review steps and strictness, keeping the build folder choice', () => {
    const changes = applySettings(project, proposed, CHOICES, context());
    expect(changes.map((c) => c.event.type)).toEqual([
      'project.toolchains_set',
      'project.services_set',
      'project.review_set',
    ]);
    expect(changes[2]?.project).toMatchObject({
      toolchains: ['rust'],
      services: ['mysql', 'redis'],
      buildPerTask: false,
      review: { steps: [{ agent: 'reviewer' }], strictness: 'strict' },
    });
  });

  it('changes only what differs, and keeps the strictness when none is proposed', () => {
    expect(applySettings(project, { toolchains: [], reviewSteps: [] }, CHOICES, context())).toEqual([]);
    const reviewed = setProjectReview(
      project,
      { steps: [{ agent: 'reviewer' }], strictness: 'strict' },
      new Set(['reviewer']),
      context(),
    ).project;
    const changes = applySettings(reviewed, { toolchains: ['rust'], reviewSteps: ['reviewer'] }, CHOICES, context());
    expect(changes.map((c) => c.event.type)).toEqual(['project.toolchains_set']);
  });

  it('leaves the services when none are proposed or they are already so', () => {
    const ticked = setProjectServices(project, ['mysql'], CHOICES.services, context()).project;
    const none = { toolchains: [], reviewSteps: [] };
    expect(applySettings(ticked, none, CHOICES, context())).toEqual([]);
    expect(applySettings(ticked, { ...none, services: ['mysql', 'mysql'] }, CHOICES, context())).toEqual([]);
    const cleared = applySettings(ticked, { ...none, services: [] }, CHOICES, context());
    expect(cleared.map((c) => [c.event.type, c.project.services])).toEqual([['project.services_set', []]]);
  });

  it('refuses a toolchain, a service or a review agent the board does not have', () => {
    expect(() => applySettings(project, { ...proposed, services: ['postgres'] }, CHOICES, context())).toThrow(
      'There is no service file services/postgres.json',
    );
    expect(() => applySettings(project, { ...proposed, toolchains: ['cobol'] }, CHOICES, context())).toThrow(
      'There is no toolchain file toolchains/cobol.json',
    );
    expect(() => applySettings(project, { ...proposed, reviewSteps: ['builder'] }, CHOICES, context())).toThrow(
      'builder cannot be a review step',
    );
  });
});
