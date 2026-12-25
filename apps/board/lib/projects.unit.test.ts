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
  checkToSave,
  limitToSave,
  pickedProject,
  PROJECT_COLORS,
  autoColor,
  colorChoiceLabel,
  pickedProjectTag,
  projectChoices,
  projectColor,
  projectLine,
  projectNames,
  projectTags,
  projectTagsByName,
  sidebarProjects,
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
    toolchains: [],
    buildPerTask: false,
    services: [],
    readyAtOnce: [],
    review: { steps: [], strictness: 'normal' },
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

describe('sidebarProjects', () => {
  it('lists all projects, then active ones and archived ones that still have cards, each with its colour and count', () => {
    const cards = [{ projectId: 'shop' }, { projectId: 'shop' }, {}];
    expect(sidebarProjects(ALL, cards)).toEqual([
      { value: ANY_PROJECT, label: 'All projects', count: 3 },
      { value: 'shop', label: 'shop', color: projectColor(SHOP), count: 2 },
      { value: 'old', label: 'old (archived)', color: projectColor(OLD), count: 0 },
      { value: 'docs', label: 'docs', color: projectColor(DOCS), count: 0 },
    ]);
  });

  it('says which projects the board can show and how each is named there', () => {
    expect(ALL.filter(filtersTo).map(filterLabel)).toEqual(['shop', 'old (archived)', 'docs']);
  });
});

describe('projectColor', () => {
  it('takes the picked colour, else always the same palette colour for the same id', () => {
    expect(projectColor({ id: 'shop', color: '#123456' })).toBe('#123456');
    expect(projectColor({ id: 'shop' })).toBe(autoColor('shop'));
    expect(PROJECT_COLORS).toContain(autoColor('shop'));
    expect(autoColor('')).toBe(PROJECT_COLORS[0]);
  });

  it('spreads ids over the palette', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `project-${String(i)}`);
    expect(new Set(ids.map(autoColor)).size).toBeGreaterThan(4);
  });
});

describe('colorChoiceLabel', () => {
  it('names the Auto choice and each palette colour', () => {
    expect(colorChoiceLabel(undefined)).toBe('Auto: worked out from the project');
    expect(colorChoiceLabel('#db2777')).toBe('Colour #db2777');
  });
});

describe('projectTags', () => {
  it('finds a project’s name and colour by its id', () => {
    expect(projectTags([project('shop', { name: 'Shop', color: '#000000' })]).get('shop')).toEqual({
      name: 'Shop',
      color: '#000000',
    });
  });
});

describe('projectTagsByName', () => {
  it('finds a project’s name and colour by its name in lower case', () => {
    expect(projectTagsByName([project('p1', { name: 'Shop' })]).get('shop')).toEqual({
      name: 'Shop',
      color: autoColor('p1'),
    });
  });
});

describe('pickedProjectTag', () => {
  it('names and colours the project every page is filtered to, and nothing when they show all', () => {
    expect(pickedProjectTag([project('shop', { name: 'Shop' })], 'shop')).toEqual({
      name: 'Shop',
      color: autoColor('shop'),
    });
    expect(pickedProjectTag(ALL, ANY_PROJECT)).toBeUndefined();
  });

  it('falls back to the id while the projects are not read yet', () => {
    expect(pickedProjectTag([], 'shop')).toEqual({ name: 'shop', color: autoColor('shop') });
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

describe('limitToSave', () => {
  it('saves an empty field as no limit and anything else as the number typed', () => {
    expect(limitToSave('  ')).toBeUndefined();
    expect(limitToSave(' 2 ')).toBe(2);
    expect(limitToSave('x')).toBeNaN();
  });
});

describe('checkToSave', () => {
  it('saves an empty command as no check, and the minutes only when typed', () => {
    expect(checkToSave('  ', '20')).toBeUndefined();
    expect(checkToSave('npm run test:e2e', ' ')).toEqual({ command: 'npm run test:e2e' });
    expect(checkToSave('npm run test:e2e', '20')).toEqual({ command: 'npm run test:e2e', timeoutMinutes: 20 });
  });
});
