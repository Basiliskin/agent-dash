import { describe, expect, it } from 'vitest';
import type { ProjectView } from '@agent-board/events';
import {
  ANY_PROJECT,
  NEW_PROJECT,
  defaultProjectId,
  filterLabel,
  filtersTo,
  initialProjectPane,
  keepsProject,
  pickedProject,
  pickedProjectName,
  projectChoices,
  projectFilterChoices,
  projectLine,
  projectNames,
  projectsHeadline,
} from './projects';

function project(id: string, more: Partial<ProjectView> = {}): ProjectView {
  const issues = { on: true, chain: 'build' };
  return {
    id,
    name: id,
    description: '',
    folder: `/code/${id}`,
    archived: false,
    issues,
    toolServers: [],
    cards: 0,
    openCards: 0,
    ...more,
  };
}

const SHOP = project('shop', { cards: 3, openCards: 1 });
const OLD = project('old', { archived: true, cards: 2 });
const BARE = project('bare', { archived: true });
const DOCS = project('docs');
const ALL = [SHOP, OLD, BARE, DOCS];

describe('projectChoices', () => {
  it('offers active projects for repo work, and "No project" first for general work', () => {
    expect(projectChoices(ALL, false)).toEqual([
      { value: 'shop', label: 'shop' },
      { value: 'docs', label: 'docs' },
    ]);
    expect(projectChoices(ALL, true)[0]).toEqual({ value: ANY_PROJECT, label: 'No project' });
  });
});

describe('defaultProjectId', () => {
  it('takes the filtered project when a card can go there, else the first active one, else none', () => {
    expect(defaultProjectId(ALL, 'docs')).toBe('docs');
    expect(defaultProjectId(ALL, 'old')).toBe('shop');
    expect(defaultProjectId(ALL, ANY_PROJECT)).toBe('shop');
    expect(defaultProjectId([OLD], ANY_PROJECT)).toBe(ANY_PROJECT);
  });
});

describe('pickedProject', () => {
  it('keeps a pick that is still offered, else falls back to the first choice', () => {
    const choices = projectChoices(ALL, false);
    expect(pickedProject(choices, 'docs')).toBe('docs');
    expect(pickedProject(choices, ANY_PROJECT)).toBe('shop');
    expect(pickedProject([], 'docs')).toBe(ANY_PROJECT);
  });
});

describe('keepsProject', () => {
  it('keeps every card for all projects, and only the project’s cards otherwise', () => {
    expect(keepsProject({}, ANY_PROJECT)).toBe(true);
    expect(keepsProject({ projectId: 'shop' }, 'shop')).toBe(true);
    expect(keepsProject({ projectId: 'docs' }, 'shop')).toBe(false);
    expect(keepsProject({}, 'shop')).toBe(false);
  });
});

describe('projectFilterChoices', () => {
  it('lists all projects, then active ones and archived ones that still have cards', () => {
    expect(projectFilterChoices(ALL).map((c) => c.label)).toEqual(['All projects', 'shop', 'old (archived)', 'docs']);
  });

  it('says which projects the board can show and how each is named there', () => {
    expect(ALL.filter(filtersTo).map(filterLabel)).toEqual(['shop', 'old (archived)', 'docs']);
  });
});

describe('pickedProjectName', () => {
  it('names the project the board is filtered to, and nothing when it shows all', () => {
    expect(pickedProjectName([project('shop', { name: 'Shop' })], 'shop')).toBe('Shop');
    expect(pickedProjectName(ALL, ANY_PROJECT)).toBeUndefined();
  });

  it('falls back to the id while the projects are not read yet', () => {
    expect(pickedProjectName([], 'shop')).toBe('shop');
  });
});

describe('projectNames', () => {
  it('finds a project’s name by its id', () => {
    expect(projectNames(ALL).get('old')).toBe('old');
  });
});

describe('projectLine', () => {
  it('counts the cards, open ones too, and says when the project is archived', () => {
    expect(projectLine(SHOP)).toBe('3 cards, 1 open');
    expect(projectLine(project('one', { cards: 1, openCards: 0 }))).toBe('1 card, 0 open');
    expect(projectLine(DOCS)).toBe('no cards yet');
    expect(projectLine(OLD)).toBe('archived · 2 cards, 0 open');
  });
});

describe('initialProjectPane', () => {
  it('opens on the first project, or on a new one when there are none', () => {
    expect(initialProjectPane(ALL)).toBe('shop');
    expect(initialProjectPane([])).toBe(NEW_PROJECT);
  });
});

describe('projectsHeadline', () => {
  it('counts the projects and the archived ones', () => {
    expect(projectsHeadline([DOCS])).toBe('1 project');
    expect(projectsHeadline(ALL)).toBe('4 projects · 2 archived');
  });
});
