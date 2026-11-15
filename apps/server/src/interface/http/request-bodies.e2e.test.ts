import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  parseAnswersBody,
  parseCostLimitBody,
  parseCreateCardBody,
  parseNoteBody,
  parseProjectBody,
  parseRejectCardBody,
  requiredQuery,
} from './request-bodies.js';

describe('parseCreateCardBody', () => {
  it('trims the title and goal and keeps a given repo', () => {
    expect(parseCreateCardBody({ title: ' T ', goal: ' G ', repoPath: '/r' })).toEqual({
      title: 'T',
      goal: 'G',
      repoPath: '/r',
    });
  });

  it('keeps a chosen template, and refuses a template together with an agent', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G', template: 'build' })).toEqual({
      title: 'T',
      goal: 'G',
      template: 'build',
    });
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', template: 'build', agent: 'builder' })).toThrow(
      'not both',
    );
  });

  it('keeps a chosen agent', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G', agent: 'planner' })).toEqual({
      title: 'T',
      goal: 'G',
      agent: 'planner',
    });
  });

  it('keeps repo or general work, and refuses general work with a repo or an unknown kind', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G', work: 'general' })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'general',
    });
    expect(parseCreateCardBody({ title: 'T', goal: 'G', work: 'repo', repoPath: '/r' })).toMatchObject({
      work: 'repo',
    });
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', work: 'general', repoPath: '/r' })).toThrow(
      'General work has no repo',
    );
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', work: 'web' })).toThrow(
      'work must be "repo" or "general"',
    );
  });

  it('keeps a picked project, and refuses a project together with a repo path', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G', projectId: 'p1' })).toEqual({
      title: 'T',
      goal: 'G',
      projectId: 'p1',
    });
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', projectId: 'p1', repoPath: '/r' })).toThrow('not both');
  });

  it('leaves the repo out when it is missing or empty', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G' })).toEqual({ title: 'T', goal: 'G' });
    expect(parseCreateCardBody({ title: 'T', goal: 'G', repoPath: '' })).toEqual({ title: 'T', goal: 'G' });
  });

  it('refuses a missing title or goal, a repo that is not text, and a body that is not an object', () => {
    expect(() => parseCreateCardBody({ goal: 'G' })).toThrow('title is required');
    expect(() => parseCreateCardBody({ title: 'T', goal: '  ' })).toThrow('goal is required');
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', repoPath: 1 })).toThrow('repoPath must be text');
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', agent: 1 })).toThrow('agent must be text');
    expect(() => parseCreateCardBody(null)).toThrow(BadRequestException);
  });
});

describe('parseProjectBody', () => {
  it('trims the fields, takes a missing description as empty, and refuses a missing name or folder', () => {
    expect(parseProjectBody({ name: ' shop ', folder: ' /code/shop ' })).toEqual({
      name: 'shop',
      description: '',
      folder: '/code/shop',
    });
    expect(parseProjectBody({ name: 'shop', folder: '/s', description: ' Carts. ' }).description).toBe('Carts.');
    expect(() => parseProjectBody({ folder: '/s' })).toThrow('name is required');
    expect(() => parseProjectBody({ name: 'shop' })).toThrow('folder is required');
    expect(() => parseProjectBody({ name: 'shop', folder: '/s', description: 1 })).toThrow('description must be text');
  });
});

describe('parseNoteBody', () => {
  it('reads the note said at a checkpoint, which may be missing', () => {
    expect(parseNoteBody({ note: 'Go with B' })).toBe('Go with B');
    expect(parseNoteBody(undefined)).toBeUndefined();
    expect(parseNoteBody({ note: '' })).toBeUndefined();
    expect(() => parseNoteBody({ note: 3 })).toThrow('note must be text');
  });
});

describe('parseRejectCardBody', () => {
  it('trims the comment and refuses a missing one', () => {
    expect(parseRejectCardBody({ comment: ' Fix it ' })).toEqual({ comment: 'Fix it', lesson: false });
    expect(() => parseRejectCardBody({})).toThrow('comment is required');
  });

  it('keeps whether a lesson was asked for, and refuses anything but true or false', () => {
    expect(parseRejectCardBody({ comment: 'Fix it', lesson: true })).toEqual({ comment: 'Fix it', lesson: true });
    expect(() => parseRejectCardBody({ comment: 'Fix it', lesson: 'yes' })).toThrow('lesson must be true or false');
  });
});

describe('parseCostLimitBody', () => {
  it('keeps a number of dollars above zero and refuses anything else', () => {
    expect(parseCostLimitBody({ limitUsd: 9.5 })).toBe(9.5);
    for (const body of [{}, { limitUsd: '9' }, { limitUsd: 0 }, { limitUsd: -1 }, undefined]) {
      expect(() => parseCostLimitBody(body)).toThrow('limitUsd must be a number of dollars above zero');
    }
  });
});

describe('requiredQuery', () => {
  it('keeps a non-empty string and refuses anything else', () => {
    expect(requiredQuery('a.md', 'path')).toBe('a.md');
    for (const value of [undefined, '', ['a', 'b']]) {
      expect(() => requiredQuery(value, 'path')).toThrow('path is required');
    }
  });
});

describe('parseAnswersBody', () => {
  it('takes one text answer for each question, and nothing else', () => {
    expect(parseAnswersBody({ answers: ['No', 'Yes'] })).toEqual(['No', 'Yes']);
    for (const body of [{}, { answers: [] }, { answers: 'No' }, { answers: ['No', 3] }, null]) {
      expect(() => parseAnswersBody(body)).toThrow(BadRequestException);
    }
  });
});
