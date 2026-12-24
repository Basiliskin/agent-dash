import { describe, expect, it } from 'vitest';
import { createCard } from './card.js';
import { backlogCard, context, laterContext } from './fixtures.test.js';
import {
  archiveProject,
  assignProject,
  createProject,
  DEFAULT_ISSUE_SETTINGS,
  editProject,
  projectFields,
  setProjectCheck,
  setProjectColor,
  setProjectLimit,
  setProjectIssues,
  setProjectReadyAtOnce,
  setProjectReview,
  setProjectToolServers,
  setProjectServices,
  setProjectToolchains,
} from './project.js';

const FIELDS = { name: ' tiny-shop ', description: ' A cart service. ', folder: ' /code/tiny-shop ' };

describe('projectFields', () => {
  it('trims the fields and needs a name and a folder, not a description', () => {
    expect(projectFields({ ...FIELDS, description: '  ' })).toEqual({
      name: 'tiny-shop',
      description: '',
      folder: '/code/tiny-shop',
    });
    expect(() => projectFields({ ...FIELDS, name: ' ' })).toThrow('A project needs a name');
    expect(() => projectFields({ ...FIELDS, folder: '' })).toThrow('A project needs a folder');
  });
});

describe('createProject', () => {
  it('makes an active project, recorded as made by the user', () => {
    const { project, event } = createProject(FIELDS, context());
    expect(project).toEqual({
      id: 'id-1',
      name: 'tiny-shop',
      description: 'A cart service.',
      folder: '/code/tiny-shop',
      archived: false,
      issues: DEFAULT_ISSUE_SETTINGS,
      toolServers: [],
      toolchains: [],
      buildPerTask: false,
      services: [],
      review: { steps: [], strictness: 'normal' },
      readyAtOnce: [],
    });
    expect(DEFAULT_ISSUE_SETTINGS).toEqual({ on: true, chain: 'build' });
    expect(event).toEqual({
      id: 'id-2',
      type: 'project.created',
      at: '2026-11-13T10:00:00.000Z',
      projectId: 'id-1',
      actor: { kind: 'user' },
      name: 'tiny-shop',
      description: 'A cart service.',
      folder: '/code/tiny-shop',
    });
  });

  it('records the first project, from the server’s own repo, as made by the server', () => {
    expect(createProject(FIELDS, context(), true).event.actor).toEqual({ kind: 'server' });
  });
});

describe('editProject', () => {
  it('changes every field and records the new ones', () => {
    const { project } = createProject(FIELDS, context());
    const edited = editProject(project, { name: 'shop', description: '', folder: '/code/shop' }, laterContext());
    expect(edited.project).toEqual({ ...project, name: 'shop', description: '', folder: '/code/shop' });
    expect(edited.event).toMatchObject({ type: 'project.edited', projectId: project.id, name: 'shop' });
  });
});

describe('archiveProject', () => {
  it('archives a project and brings it back, refusing to do either twice', () => {
    const { project } = createProject(FIELDS, context());
    const archived = archiveProject(project, true, laterContext());
    expect(archived.project.archived).toBe(true);
    expect(archived.event).toMatchObject({ type: 'project.archived', projectId: project.id });
    expect(() => archiveProject(archived.project, true, laterContext())).toThrow('already archived');
    const restored = archiveProject(archived.project, false, laterContext());
    expect(restored.project.archived).toBe(false);
    expect(restored.event.type).toBe('project.restored');
    expect(() => archiveProject(project, false, laterContext())).toThrow('not archived');
  });
});

describe('assignProject', () => {
  it('puts a card made before projects into one, once', () => {
    const { card, events } = assignProject(backlogCard(), 'p1', laterContext());
    expect(card.projectId).toBe('p1');
    expect(events).toEqual([
      {
        id: 'later-1',
        type: 'card.project_assigned',
        at: '2026-11-13T11:00:00.000Z',
        cardId: card.id,
        actor: { kind: 'server' },
        projectId: 'p1',
      },
    ]);
    expect(() => assignProject(card, 'p2', laterContext())).toThrow('already belongs');
  });
});

describe('a new card in a project', () => {
  it('keeps its project and records it', () => {
    const { card, events } = createCard(
      { title: 'T', goal: 'G', work: { kind: 'general' }, projectId: 'p1', tasks: [{ agent: 'builder', title: 'T' }] },
      context(),
    );
    expect(card.projectId).toBe('p1');
    expect(events[0]).toMatchObject({ type: 'card.created', projectId: 'p1' });
  });
});

describe('setProjectIssues', () => {
  it('turns the issue sync off or picks a chain, refusing a blank chain and a change to nothing', () => {
    const { project } = createProject(FIELDS, context());
    const { project: off, event } = setProjectIssues(project, { on: false, chain: ' checker ' }, laterContext());
    expect(off.issues).toEqual({ on: false, chain: 'checker' });
    expect(event).toMatchObject({ type: 'project.issues_set', projectId: project.id, actor: { kind: 'user' } });
    expect(event).toMatchObject({ issues: { on: false, chain: 'checker' } });
    expect(() => setProjectIssues(project, { on: true, chain: ' ' }, laterContext())).toThrow(
      'Issue cards need a template or an agent',
    );
    expect(() => setProjectIssues(off, { on: false, chain: 'checker' }, laterContext())).toThrow(
      'The issue settings are already so',
    );
  });

  it('follows a Jira Cloud project, tidying its site and key, and refuses any other site or key', () => {
    const { project } = createProject(FIELDS, context());
    const jira = { site: ' https://Acme.atlassian.net/jira/ ', key: 'shop ' };
    const { project: followed } = setProjectIssues(project, { on: true, chain: 'build', jira }, laterContext());
    expect(followed.issues).toEqual({ on: true, chain: 'build', jira: { site: 'acme.atlassian.net', key: 'SHOP' } });
    const set = (site: string, key: string) => () =>
      setProjectIssues(project, { on: true, chain: 'build', jira: { site, key } }, laterContext());
    expect(set('jira.acme.com', 'SHOP')).toThrow('The Jira site must be a Jira Cloud one');
    expect(set('acme.atlassian.net', 'S')).toThrow('The Jira project key must be letters and digits');
    const back = setProjectIssues(followed, { on: true, chain: 'build' }, laterContext());
    expect(back.project.issues).toEqual({ on: true, chain: 'build' });
  });
});

describe('setProjectReview', () => {
  it('sets the review steps and strictness as the user, refusing an agent that does not review and a change to nothing', () => {
    const { project } = createProject(FIELDS, context());
    const reviewers = new Set(['reviewer', 'security-reviewer']);
    const review = {
      steps: [{ agent: 'security-reviewer' }, { agent: 'reviewer', strictness: 'light' as const }],
      strictness: 'strict' as const,
    };
    const { project: set, event } = setProjectReview(project, review, reviewers, laterContext());
    expect(set.review).toEqual(review);
    expect(event).toMatchObject({ type: 'project.review_set', actor: { kind: 'user' }, projectId: project.id, review });
    expect(() => setProjectReview(set, review, reviewers, laterContext())).toThrow('The review steps are already so');
    expect(() =>
      setProjectReview(project, { steps: [{ agent: 'builder' }], strictness: 'normal' }, reviewers, laterContext()),
    ).toThrow('builder cannot be a review step');
  });
});

describe('setProjectServices', () => {
  it('ticks services, sorted and once each, refusing an unknown file and a change to nothing', () => {
    const { project } = createProject({ name: 'shop', description: '', folder: '/shop' }, laterContext());
    const known = ['mysql', 'redis'];
    const { project: set, event } = setProjectServices(project, ['redis', 'mysql', 'redis'], known, laterContext());
    expect(set).toEqual({ ...project, services: ['mysql', 'redis'] });
    expect(event).toMatchObject({
      type: 'project.services_set',
      projectId: project.id,
      actor: { kind: 'user' },
      services: ['mysql', 'redis'],
    });
    expect(() => setProjectServices(set, ['postgres'], known, laterContext())).toThrow(
      'There is no service file services/postgres.json',
    );
    expect(() => setProjectServices(set, ['redis', 'mysql'], known, laterContext())).toThrow(
      'The services are already so',
    );
    expect(setProjectServices(set, [], known, laterContext()).project.services).toEqual([]);
  });
});

describe('setProjectToolchains', () => {
  it('turns toolchains on, sorted, and the build folder choice, refusing an unknown file and a change to nothing', () => {
    const { project } = createProject(FIELDS, context());
    const known = ['python-uv', 'rust'];
    const { project: set, event } = setProjectToolchains(
      project,
      { toolchains: ['rust', 'python-uv', 'rust'], buildPerTask: false },
      known,
      laterContext(),
    );
    expect(set).toMatchObject({ toolchains: ['python-uv', 'rust'], buildPerTask: false });
    expect(event).toMatchObject({
      type: 'project.toolchains_set',
      actor: { kind: 'user' },
      toolchains: ['python-uv', 'rust'],
      buildPerTask: false,
    });
    expect(() =>
      setProjectToolchains(project, { toolchains: ['go'], buildPerTask: false }, known, laterContext()),
    ).toThrow('There is no toolchain file toolchains/go.json');
    const same = { toolchains: ['rust', 'python-uv'], buildPerTask: false };
    expect(() => setProjectToolchains(set, same, known, laterContext())).toThrow('The toolchains are already so');
  });

  it('saves a change to the build folder alone', () => {
    const { project } = createProject(FIELDS, context());
    const { project: set, event } = setProjectToolchains(
      project,
      { toolchains: [], buildPerTask: true },
      [],
      laterContext(),
    );
    expect(set.buildPerTask).toBe(true);
    expect(event).toMatchObject({ toolchains: [], buildPerTask: true });
  });
});

describe('setProjectToolServers', () => {
  it('ticks per-project servers on, sorted, refusing one that is not per-project and a change to nothing', () => {
    const { project } = createProject(FIELDS, context());
    const { project: set, event } = setProjectToolServers(
      project,
      ['db', 'docs', 'db'],
      ['db', 'docs'],
      laterContext(),
    );
    expect(set.toolServers).toEqual(['db', 'docs']);
    expect(event).toMatchObject({
      type: 'project.tool_servers_set',
      actor: { kind: 'user' },
      toolServers: ['db', 'docs'],
    });
    expect(() => setProjectToolServers(project, ['playwright'], ['db'], laterContext())).toThrow(
      'tools/playwright.json is not a per-project tool server',
    );
    expect(() => setProjectToolServers(set, ['docs', 'db'], ['db', 'docs'], laterContext())).toThrow(
      'The tool servers are already so',
    );
    expect(setProjectToolServers(set, [], [], laterContext()).project.toolServers).toEqual([]);
  });
});

describe('setProjectColor', () => {
  it('picks a #rrggbb colour in lower case, goes back to the worked-out one, and refuses a non-colour or no change', () => {
    const { project } = createProject(FIELDS, context());
    const { project: picked, event } = setProjectColor(project, ' #DB2777 ', laterContext());
    expect(picked.color).toBe('#db2777');
    expect(event).toMatchObject({ type: 'project.color_set', actor: { kind: 'user' }, color: '#db2777' });
    expect(() => setProjectColor(picked, '#db2777', laterContext())).toThrow('The project already has that colour');
    expect(() => setProjectColor(project, 'pink', laterContext())).toThrow('A colour is written #rrggbb');
    const back = setProjectColor(picked, undefined, laterContext());
    expect(back.project).toEqual(project);
    expect(back.event).toMatchObject({ type: 'project.color_set', color: null });
    expect(() => setProjectColor(project, undefined, laterContext())).toThrow('The project already has that colour');
  });
});

describe('setProjectReadyAtOnce', () => {
  it('starts with nothing ticked, keeps the kinds in the page’s order, and refuses an unknown kind or no change', () => {
    const { project } = createProject(FIELDS, context());
    expect(project.readyAtOnce).toEqual([]);
    const { project: set, event } = setProjectReadyAtOnce(project, ['issue', 'own', 'own'], laterContext());
    expect(set.readyAtOnce).toEqual(['own', 'issue']);
    expect(event).toMatchObject({
      type: 'project.ready_at_once_set',
      projectId: project.id,
      actor: { kind: 'user' },
      readyAtOnce: ['own', 'issue'],
    });
    expect(() => setProjectReadyAtOnce(set, ['own', 'issue'], laterContext())).toThrow(
      'The Backlog setting is already so',
    );
    expect(() => setProjectReadyAtOnce(set, ['everything' as 'own'], laterContext())).toThrow(
      'There is no kind of card called everything',
    );
    expect(setProjectReadyAtOnce(set, [], laterContext()).project.readyAtOnce).toEqual([]);
  });
});

describe('setProjectLimit', () => {
  it('sets a whole number of working cards, takes it off, and refuses anything else or no change', () => {
    const { project } = createProject(FIELDS, context());
    const { project: limited, event } = setProjectLimit(project, 1, laterContext());
    expect(limited.limit).toBe(1);
    expect(event).toMatchObject({ type: 'project.limit_set', actor: { kind: 'user' }, limit: 1 });
    expect(() => setProjectLimit(limited, 1, laterContext())).toThrow('The project already has that limit');
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => setProjectLimit(project, bad, laterContext())).toThrow('whole number of cards, 1 or more');
    }
    const off = setProjectLimit(limited, undefined, laterContext());
    expect(off.project).toEqual(project);
    expect(off.event).toMatchObject({ type: 'project.limit_set', limit: null });
    expect(() => setProjectLimit(project, undefined, laterContext())).toThrow('The project has no limit');
  });
});

describe('setProjectCheck', () => {
  it('sets a check, changes its time limit, takes it off, and refuses no change', () => {
    const { project } = createProject(FIELDS, context());
    const e2e = { command: 'npm run test:e2e', timeoutMinutes: 15 };
    const { project: checked, event } = setProjectCheck(project, e2e, laterContext());
    expect(checked.check).toEqual(e2e);
    expect(event).toMatchObject({ type: 'project.check_set', actor: { kind: 'user' }, check: e2e });
    expect(() => setProjectCheck(checked, { ...e2e }, laterContext())).toThrow('The project already has that check');
    const longer = setProjectCheck(checked, { ...e2e, timeoutMinutes: 30 }, laterContext());
    expect(longer.project.check?.timeoutMinutes).toBe(30);
    const off = setProjectCheck(checked, undefined, laterContext());
    expect(off.project).toEqual(project);
    expect(off.event).toMatchObject({ type: 'project.check_set', check: null });
    expect(() => setProjectCheck(project, undefined, laterContext())).toThrow('The project has no check');
  });
});
