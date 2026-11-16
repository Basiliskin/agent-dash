import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOOLS,
  folderName,
  freeName,
  newAgentBody,
  newAgentForm,
  newAgentProblem,
  skillHeader,
  skillPaths,
} from './new-agent';

const PDF_FORMS = [
  '---',
  'name: pdf-forms',
  'description: Fill in PDF forms from structured data.',
  'allowed-tools: Bash(python3:*), Read Write',
  '---',
  '',
  '# PDF forms',
].join('\n');

describe(skillPaths.name, () => {
  it('names each file from inside the picked folder and leaves hidden files and folders out', () => {
    const picked = ['pdf-forms/SKILL.md', 'pdf-forms/scripts/fill.py', 'pdf-forms/.DS_Store', 'pdf-forms/.git/HEAD'];
    expect(skillPaths(picked.map((relativePath) => ({ relativePath, file: relativePath })))).toEqual({
      folder: 'pdf-forms',
      files: [
        { path: 'SKILL.md', file: 'pdf-forms/SKILL.md' },
        { path: 'scripts/fill.py', file: 'pdf-forms/scripts/fill.py' },
      ],
    });
    expect(skillPaths([])).toEqual({ folder: '', files: [] });
    expect(skillPaths([{ relativePath: 'loose.md', file: 1 }]).files).toEqual([]);
  });
});

describe(skillHeader.name, () => {
  it('reads the name, the description and the tools allowed-tools names, without their rules', () => {
    expect(skillHeader(PDF_FORMS)).toEqual({
      name: 'pdf-forms',
      description: 'Fill in PDF forms from structured data.',
      tools: ['Bash', 'Read', 'Write'],
    });
  });

  it('reads quoted values, lists, folded text and Windows line ends', () => {
    const md = [
      '---',
      'name: "Release Notes"',
      'description: >',
      '  Writes release notes',
      '  from merged pull requests.',
      'allowed-tools:',
      '  - Read',
      '  - Bash(git log:*)',
      '  - Read',
      'stray line',
      '---',
    ].join('\r\n');
    expect(skillHeader(md)).toEqual({
      name: 'Release Notes',
      description: 'Writes release notes from merged pull requests.',
      tools: ['Read', 'Bash'],
    });
  });

  it('finds nothing without frontmatter, and leaves out empty fields', () => {
    expect(skillHeader('# Just text')).toEqual({});
    expect(skillHeader('---\nname:\nallowed-tools:\n')).toEqual({});
    expect(skillHeader('  indented before any key\n')).toEqual({});
    expect(skillHeader('---\n  indented before any key\nname: x\n---')).toEqual({ name: 'x' });
  });
});

describe(folderName.name, () => {
  it('makes a name fit for a folder', () => {
    expect(folderName('Release Notes!')).toBe('release-notes');
    expect(folderName('2fa_helper')).toBe('fa-helper');
    expect(folderName('***')).toBe('agent');
  });
});

describe(freeName.name, () => {
  it('adds the first free number to a taken name', () => {
    expect(freeName('pdf-forms', ['builder'])).toBe('pdf-forms');
    expect(freeName('reviewer', ['reviewer', 'reviewer-2'])).toBe('reviewer-3');
  });
});

describe(newAgentForm.name, () => {
  it('fills the fields from SKILL.md: a free name, a role pointing at the skill, its tools and the limits', () => {
    const form = newAgentForm('folder', PDF_FORMS, ['pdf-forms']);
    expect(form).toMatchObject({
      name: 'pdf-forms-2',
      tools: 'Bash, Read, Write',
      toolsFrom: 'skill',
      maxTurns: '60',
      timeLimitMinutes: '30',
      model: '',
      skill: 'pdf-forms',
    });
    expect(form.role).toMatch(/^Fill in PDF forms from structured data\.\n\nUse the `pdf-forms` skill/);
  });

  it('falls back to the folder’s name and the default tools', () => {
    const form = newAgentForm('Task Model', '# no frontmatter', []);
    expect(form).toMatchObject({ name: 'task-model', skill: 'task-model', toolsFrom: 'default' });
    expect(form.tools).toBe(DEFAULT_TOOLS.join(', '));
    expect(form.role).toMatch(/^You do the work the task-model skill describes\./);
  });
});

describe(newAgentProblem.name, () => {
  const form = newAgentForm('x', PDF_FORMS, []);
  it('says what the server would refuse, and nothing when the fields are fine', () => {
    expect(newAgentProblem(form, [])).toBeUndefined();
    expect(newAgentProblem({ ...form, name: 'PDF' }, [])).toMatch(/lowercase/);
    expect(newAgentProblem(form, ['pdf-forms'])).toBe('There is already an agent named pdf-forms');
    expect(newAgentProblem({ ...form, role: ' ' }, [])).toBe('An agent needs a role');
    expect(newAgentProblem({ ...form, maxTurns: '' }, [])).toMatch(/Max turns/);
    expect(newAgentProblem({ ...form, timeLimitMinutes: '-1' }, [])).toMatch(/time limit/);
  });
});

describe(newAgentBody.name, () => {
  it('sends the tools as a list, the limits as numbers, and the model only when picked', () => {
    const form = { ...newAgentForm('x', PDF_FORMS, []), name: ' pdf ', tools: 'Read, , Bash ' };
    const files = [{ path: 'SKILL.md', data: 'LS0t' }];
    expect(newAgentBody(form, files)).toEqual({
      name: 'pdf',
      role: form.role,
      tools: ['Read', 'Bash'],
      maxTurns: 60,
      timeLimitMinutes: 30,
      skill: { name: 'pdf-forms', files },
    });
    expect(newAgentBody({ ...form, model: ' opus ' }, files).model).toBe('opus');
  });
});
