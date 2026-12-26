import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  parseAnswersBody,
  parseAutoSettingBody,
  parseCardAutoBody,
  parseCostLimitBody,
  parseCreateCardBody,
  parseDeleteBranchesBody,
  parseEditCardBody,
  parseLimitsBody,
  parseNewAgentBody,
  parseNewTemplateBody,
  parseNoteBody,
  parseWithoutChanges,
  parseProjectBody,
  parseProjectCheckBody,
  parseProjectIssuesBody,
  parseNamesBody,
  parseProjectReviewBody,
  parseProjectToolchainsBody,
  parseProjectColorBody,
  parseProjectReadyAtOnceBody,
  parseProjectLimitBody,
  parseRejectCardBody,
  parseScheduleBody,
  parseTriggerBody,
  parseTriggerName,
  requiredQuery,
} from './request-bodies.js';

describe('parseNewTemplateBody', () => {
  it('takes a name, a summary and a chain', () => {
    const tasks = [{ agent: 'builder', title: 'Build' }];
    expect(parseNewTemplateBody({ name: ' b ', summary: ' S ', tasks })).toEqual({ name: 'b', summary: 'S', tasks });
    expect(() => parseNewTemplateBody({ name: 'b', summary: 'S' })).toThrow('tasks must be a list');
    expect(() => parseNewTemplateBody({ name: 'b', tasks })).toThrow('summary is required');
  });
});

describe('parseCreateCardBody', () => {
  it('keeps Auto merge when given, and refuses anything but true or false', () => {
    expect(parseCreateCardBody({ title: 'T', goal: 'G', autoMerge: true })).toMatchObject({ autoMerge: true });
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', autoMerge: 'yes' })).toThrow(
      'autoMerge must be true or false',
    );
  });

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
      'only one',
    );
  });

  it('keeps a chain composed for the card, refusing it beside an agent and refusing a task it cannot read', () => {
    const tasks = [
      { agent: 'griller', title: 'Ask', checkpoint: 'fresh' },
      { agent: 'builder', title: 'Build', extra: 1 },
    ];
    expect(parseCreateCardBody({ title: 'T', goal: 'G', tasks })).toEqual({
      title: 'T',
      goal: 'G',
      tasks: [
        { agent: 'griller', title: 'Ask', checkpoint: 'fresh' },
        { agent: 'builder', title: 'Build' },
      ],
    });
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', tasks, agent: 'builder' })).toThrow('only one');
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', tasks: 'builder' })).toThrow('tasks must be a list');
    expect(() => parseCreateCardBody({ title: 'T', goal: 'G', tasks: [{ agent: 'a' }] })).toThrow('agent and a title');
    expect(() =>
      parseCreateCardBody({ title: 'T', goal: 'G', tasks: [{ agent: 'a', title: 't', checkpoint: true }] }),
    ).toThrow('checkpoint must be');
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

describe('parseWithoutChanges', () => {
  it('is true only when the body says so', () => {
    expect(parseWithoutChanges({ withoutChanges: true })).toBe(true);
    expect(parseWithoutChanges(undefined)).toBe(false);
    expect(() => parseWithoutChanges({ withoutChanges: 'yes' })).toThrow('withoutChanges must be true or false');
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

describe('parseLimitsBody', () => {
  it('keeps each limit given as a number, drops a null one, and refuses other keys and values', () => {
    expect(parseLimitsBody({ maxTurns: 60, taskCostUsd: null, cardCostUsd: 0 })).toEqual({
      maxTurns: 60,
      cardCostUsd: 0,
    });
    expect(parseLimitsBody(undefined)).toEqual({});
    expect(() => parseLimitsBody({ colour: 1 })).toThrow('colour is not a limit');
    expect(() => parseLimitsBody({ timeLimitMinutes: '5' })).toThrow('timeLimitMinutes must be a number');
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

describe('parseEditCardBody', () => {
  it('keeps a trimmed title and goal and refuses either one missing or empty', () => {
    expect(parseEditCardBody({ title: ' T ', goal: 'G\n' })).toEqual({ title: 'T', goal: 'G' });
    expect(() => parseEditCardBody({ title: 'T' })).toThrow('goal is required');
    expect(() => parseEditCardBody({ title: '', goal: 'G' })).toThrow('title is required');
  });

  it('keeps the chain’s steps, each with the id of the task it keeps, and refuses an id that is not text', () => {
    const tasks = [
      { taskId: 't1', agent: 'builder', title: 'Build', checkpoint: 'fresh' },
      { agent: 'reviewer', title: 'Review' },
    ];
    expect(parseEditCardBody({ title: 'T', goal: 'G', tasks })).toEqual({ title: 'T', goal: 'G', tasks });
    const bad = [{ taskId: 7, agent: 'builder', title: 'Build' }];
    expect(() => parseEditCardBody({ title: 'T', goal: 'G', tasks: bad })).toThrow('taskId must be text');
    expect(() => parseEditCardBody({ title: 'T', goal: 'G', tasks: 'x' })).toThrow('tasks must be a list');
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

describe('parseProjectLimitBody', () => {
  it('takes a number of cards, or null for no limit, and refuses anything else', () => {
    expect(parseProjectLimitBody({ limit: 1 })).toBe(1);
    expect(parseProjectLimitBody({ limit: null })).toBeUndefined();
    expect(() => parseProjectLimitBody({})).toThrow('limit must be a number of cards');
    expect(() => parseProjectLimitBody({ limit: '1' })).toThrow('limit must be a number of cards');
  });
});

describe('parseProjectColorBody', () => {
  it('takes a colour, or null for the worked-out one', () => {
    expect(parseProjectColorBody({ color: '#db2777' })).toBe('#db2777');
    expect(parseProjectColorBody({ color: null })).toBeUndefined();
    expect(() => parseProjectColorBody({})).toThrow('color must be a colour');
    expect(() => parseProjectColorBody({ color: 3 })).toThrow('color must be a colour');
  });
});

describe('parseProjectReadyAtOnceBody', () => {
  it('takes the list of kinds, leaving each name to the domain, and refuses anything else', () => {
    expect(parseProjectReadyAtOnceBody({ readyAtOnce: ['own', 'issue'] })).toEqual(['own', 'issue']);
    expect(parseProjectReadyAtOnceBody({ readyAtOnce: [] })).toEqual([]);
    expect(() => parseProjectReadyAtOnceBody({ readyAtOnce: [1] })).toThrow('readyAtOnce must be a list');
    expect(() => parseProjectReadyAtOnceBody({})).toThrow('readyAtOnce must be a list');
  });
});

describe('parseNamesBody', () => {
  it('takes the list of ticked names under its key, refusing anything else', () => {
    expect(parseNamesBody({ toolServers: ['db'] }, 'toolServers')).toEqual(['db']);
    expect(parseNamesBody({ services: [] }, 'services')).toEqual([]);
    expect(() => parseNamesBody({ services: [1] }, 'services')).toThrow('services must be a list of names');
    expect(() => parseNamesBody({}, 'toolServers')).toThrow('toolServers must be a list of names');
  });
});

describe('parseProjectReviewBody', () => {
  it('takes the steps in order and the strictness, leaving the names and levels to the domain', () => {
    const review = {
      steps: [{ agent: 'reviewer' }, { agent: 'security-reviewer', strictness: 'strict' }],
      strictness: 'normal',
    };
    expect(parseProjectReviewBody(review)).toEqual(review);
    expect(() => parseProjectReviewBody({ strictness: 'normal' })).toThrow('steps must be a list');
    expect(() => parseProjectReviewBody({ steps: [] })).toThrow('strictness must be light, normal or strict');
    expect(() => parseProjectReviewBody({ steps: [{}], strictness: 'normal' })).toThrow('Each step needs an agent');
    expect(() => parseProjectReviewBody({ steps: [{ agent: 'a', strictness: 2 }], strictness: 'normal' })).toThrow(
      'A step’s strictness must be light, normal or strict',
    );
  });
});

describe('parseProjectToolchainsBody', () => {
  it('takes the toolchain names and the build folder choice, refusing anything else', () => {
    expect(parseProjectToolchainsBody({ toolchains: ['rust'], buildPerTask: true })).toEqual({
      toolchains: ['rust'],
      buildPerTask: true,
    });
    expect(() => parseProjectToolchainsBody({ toolchains: [1], buildPerTask: false })).toThrow(
      'toolchains must be a list',
    );
    expect(() => parseProjectToolchainsBody({ toolchains: [] })).toThrow('buildPerTask must be true or false');
  });
});

describe('parseProjectIssuesBody', () => {
  it('takes whether the sync is on and the chain, refusing anything else', () => {
    expect(parseProjectIssuesBody({ on: false, chain: ' build ' })).toEqual({ on: false, chain: 'build' });
    expect(() => parseProjectIssuesBody({ on: 'no', chain: 'build' })).toThrow('on must be true or false');
    expect(() => parseProjectIssuesBody({ on: true })).toThrow('chain is required');
  });

  it('takes the Jira project to follow, or none when it is null', () => {
    const jira = { site: 'acme.atlassian.net', key: 'SHOP' };
    expect(parseProjectIssuesBody({ on: true, chain: 'build', jira })).toEqual({ on: true, chain: 'build', jira });
    expect(parseProjectIssuesBody({ on: true, chain: 'build', jira: null })).toEqual({ on: true, chain: 'build' });
    expect(() => parseProjectIssuesBody({ on: true, chain: 'build', jira: { site: 'a' } })).toThrow('key is required');
  });
});

describe('parseTriggerBody and parseScheduleBody', () => {
  it('take a card, repo work unless it says general, and a schedule’s cron time', () => {
    expect(parseTriggerBody({ title: 'T', goal: 'G', template: 'build', project: '' })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'repo',
      template: 'build',
    });
    expect(parseScheduleBody({ cron: '0 9 * * 1', title: 'T', goal: 'G', work: 'general', agent: 'x' })).toEqual({
      cron: '0 9 * * 1',
      title: 'T',
      goal: 'G',
      work: 'general',
      agent: 'x',
    });
    expect(() => parseScheduleBody({ title: 'T', goal: 'G' })).toThrow('cron is required');
    expect(() => parseTriggerBody({ title: 'T', goal: 'G', work: 'elsewhere' })).toThrow(BadRequestException);
    expect(() => parseTriggerBody({ title: 'T', goal: 'G', agent: 3 })).toThrow('agent must be text');
  });

  it('take a new file’s name', () => {
    expect(parseTriggerName({ name: ' nightly ' })).toBe('nightly');
    expect(() => parseTriggerName({})).toThrow('name is required');
  });
});

describe('parseNewAgentBody', () => {
  const body = {
    name: ' pdf-forms ',
    role: 'Fills forms.',
    tools: ['Read'],
    maxTurns: 60,
    timeLimitMinutes: 30,
    model: 'opus',
    skill: { name: 'pdf-forms', files: [{ path: 'SKILL.md', data: Buffer.from('hi').toString('base64') }] },
  };

  it('reads the agent’s fields and decodes each skill file', () => {
    const input = parseNewAgentBody(body);
    expect(input).toMatchObject({ name: 'pdf-forms', tools: ['Read'], maxTurns: 60, model: 'opus' });
    expect(Buffer.from(input.skill.files[0]?.bytes ?? []).toString()).toBe('hi');
    expect(parseNewAgentBody({ ...body, model: '' })).not.toHaveProperty('model');
  });

  it('refuses tools that are not a list of text, limits that are not numbers, and files without contents', () => {
    expect(() => parseNewAgentBody({ ...body, tools: [1] })).toThrow('tools must be a list');
    expect(() => parseNewAgentBody({ ...body, timeLimitMinutes: '30' })).toThrow('timeLimitMinutes must be a number');
    expect(() => parseNewAgentBody({ ...body, skill: {} })).toThrow('name is required');
    expect(() => parseNewAgentBody({ ...body, skill: { name: 's' } })).toThrow('skill.files must be a list');
    expect(() => parseNewAgentBody({ ...body, skill: { name: 's', files: [{ path: 'a' }] } })).toThrow(
      'needs a path and its contents',
    );
  });
});

describe('parseDeleteBranchesBody', () => {
  it('takes the branch names and whether the user confirmed, which is no by default', () => {
    expect(parseDeleteBranchesBody({ branches: ['task/a'] })).toEqual({ names: ['task/a'], confirm: false });
    expect(parseDeleteBranchesBody({ branches: [], confirm: true })).toEqual({ names: [], confirm: true });
  });

  it('refuses names that are not a list of text, and a confirm that is not true or false', () => {
    expect(() => parseDeleteBranchesBody({})).toThrow(BadRequestException);
    expect(() => parseDeleteBranchesBody({ branches: [1] })).toThrow('branches must be a list of branch names');
    expect(() => parseDeleteBranchesBody({ branches: [], confirm: 'yes' })).toThrow('confirm must be true or false');
  });
});

describe('parseAutoSettingBody and parseCardAutoBody', () => {
  it('take Settings’ switch as true or false, and a card’s as true, false or null', () => {
    expect(parseAutoSettingBody({ on: false })).toBe(false);
    expect(() => parseAutoSettingBody({ on: 'off' })).toThrow(BadRequestException);
    expect(parseCardAutoBody({ auto: null })).toBeNull();
    expect(parseCardAutoBody({ auto: true })).toBe(true);
    expect(() => parseCardAutoBody({})).toThrow(BadRequestException);
  });
});

describe('parseProjectCheckBody', () => {
  it('takes a command with an optional time limit, or null for none', () => {
    expect(parseProjectCheckBody({ check: null })).toBeUndefined();
    expect(parseProjectCheckBody({ check: { command: 'npm test' } })).toEqual({ command: 'npm test' });
    expect(parseProjectCheckBody({ check: { command: 'npm test', timeoutMinutes: 5 } })).toEqual({
      command: 'npm test',
      timeoutMinutes: 5,
    });
    expect(() => parseProjectCheckBody({ check: 'npm test' })).toThrow(BadRequestException);
    expect(() => parseProjectCheckBody({ check: { command: 1 } })).toThrow(BadRequestException);
    expect(() => parseProjectCheckBody({ check: { command: 'x', timeoutMinutes: '5' } })).toThrow(BadRequestException);
  });
});
