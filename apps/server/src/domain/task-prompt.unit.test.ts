import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import {
  BRIEF_COMMITS,
  buildFixPrompt,
  buildFreshSendBackNote,
  buildRejectionPrompt,
  buildResumePrompt,
  buildSendBackNote,
  buildTaskPrompt,
} from './task-prompt.js';

const task = { id: 't1', agent: 'builder', title: 'Add route', status: 'pending' } as const;
const card: Card = {
  id: 'c1',
  title: 'Add route',
  goal: '  Add GET /health.  ',
  work: { kind: 'repo', repoPath: '/r' },
  column: 'ready',
  tasks: [task],
};

describe('buildTaskPrompt', () => {
  it('starts with the role, then the card, then the rules, the handoff headings and the optional replies', () => {
    const prompt = buildTaskPrompt({ card, task, role: 'You are a careful builder.\n' });
    expect(prompt.startsWith('You are a careful builder.\n\n# Card: Add route\n\nAdd GET /health.\n')).toBe(true);
    expect(prompt).toContain('You are the builder for this card.');
    expect(prompt).toContain('Never push.');
    expect(prompt).toContain('anything you write above them is lost');
    const foreground = 'Run every command whose result you need in the foreground';
    expect(prompt).toContain(foreground);
    expect(buildResumePrompt('repo')).toContain(foreground);
    expect(prompt).toContain(
      '## Done\n## Found\n## Left\n## Risks\n\nAfter the note you may add a "## Replies" section',
    );
    expect(prompt.endsWith('The user can send any of them in one click.')).toBe(true);
    expect(prompt).not.toContain('How to sort what you find');
  });

  it('tells an agent that reviews how to sort what it finds, at its task’s strictness or its card’s', () => {
    const reviewing = buildTaskPrompt({ card: { ...card, strictness: 'light' }, task, role: 'R', reviews: true });
    expect(reviewing).toContain('## How to sort what you find (strictness: Light)');
    const own = buildTaskPrompt({ card, task: { ...task, strictness: 'strict' }, role: 'R', reviews: true });
    expect(own).toContain('(strictness: Strict)');
    expect(own.indexOf('`## Notes`')).toBeLessThan(own.indexOf('"## Replies"'));
  });
});

describe('buildTaskPrompt with attachments', () => {
  const shot = { number: 1, name: 'shot.png', mediaType: 'image/png', size: 10 };
  const sent = { number: 2, name: 'log.txt', mediaType: 'text/plain', size: 5, taskId: 't1' };

  it('lists the goal’s files after the goal, and leaves out those sent back to a task', () => {
    const withFiles = { ...card, attachments: [shot, sent] };
    const prompt = buildTaskPrompt({ card: withFiles, task, role: 'Role.', attachmentsFolder: '/a/c1' });
    expect(prompt).toContain('Add GET /health.\n\n# Attachments\n');
    expect(prompt).toContain('[image 1] shot.png: /a/c1/1-shot.png');
    expect(prompt).not.toContain('log.txt');
  });

  it('adds no section when the goal has no files', () => {
    expect(buildTaskPrompt({ card, task, role: 'Role.', attachmentsFolder: '/a/c1' })).not.toContain('# Attachments');
  });

  it('puts a send-back’s file lines after its comment', () => {
    const prompt = buildRejectionPrompt('See [file 2]', 'repo', ['# Attachments', '[file 2] log.txt: /a/2-log.txt']);
    expect(prompt).toContain('See [file 2]\n\n# Attachments\n[file 2] log.txt: /a/2-log.txt\n');
  });
});

describe('buildTaskPrompt for a task resolving conflicts', () => {
  it('asks to merge the base in and resolve the conflicts, not to redo the work', () => {
    const done = { ...task, status: 'done', branch: 'task/t1' } as const;
    const fixing = { id: 't2', agent: 'builder', title: 'Merge', status: 'running', updatesFrom: 'main' } as const;
    const prompt = buildTaskPrompt({ card: { ...card, tasks: [done, fixing] }, task: fixing, role: 'Role.' });
    expect(prompt).toContain('it now conflicts with main');
    expect(prompt).toContain('The server has already started `git merge origin/main` in your worktree');
    expect(prompt).toContain('`git commit --no-edit`');
    expect(prompt).toContain('Never push.');
    expect(prompt).not.toContain('Your branch starts');
  });
});

describe('buildTaskPrompt in a project', () => {
  it('names the project before the card, with its description as background when it has one', () => {
    const project = { name: 'tiny-shop', description: 'A cart service; tests use node --test.', folder: '/r' };
    expect(buildTaskPrompt({ card, task, role: 'Role.', project })).toContain(
      'Role.\n\n# Project: tiny-shop\n\nA cart service; tests use node --test.\n\n# Card: Add route\n',
    );
    expect(buildTaskPrompt({ card, task, role: 'Role.', project: { ...project, description: '' } })).toContain(
      'Role.\n\n# Project: tiny-shop\n\n# Card: Add route\n',
    );
  });
});

describe('buildTaskPrompt in a chain', () => {
  const note = { done: 'Found the bug', found: 'Old API', left: 'Fix it', risks: 'None' };
  const chain: Card = {
    ...card,
    tasks: [
      { id: 'a', agent: 'investigator', title: 'Look', status: 'done', handoffNote: note },
      { id: 'x', agent: 'planner', title: 'Skipped', status: 'cancelled' },
      { id: 'b', agent: 'builder', title: 'Fix', status: 'running' },
      { id: 'c', agent: 'reviewer', title: 'Review', status: 'pending' },
    ],
  };

  it('shows the chain, this task’s place, earlier handoff notes and how to propose plan edits', () => {
    const prompt = buildTaskPrompt({
      card: chain,
      task: { ...chain.tasks[2], id: 'b' } as Card['tasks'][number],
      role: 'Role',
    });
    expect(prompt).toContain(
      '1. investigator: Look (done)\n2. planner: Skipped (cancelled)\n3. builder: Fix ← you\n4. reviewer: Review\n',
    );
    expect(prompt).toContain(
      '## Handoff from investigator: Look\n\nDone: Found the bug\nFound: Old API\nLeft: Fix it\nRisks: None',
    );
    expect(prompt).toContain('## Plan edits');
  });

  it('leaves out notes of later tasks and of tasks without one', () => {
    const first = buildTaskPrompt({
      card: chain,
      task: { id: 'a', agent: 'investigator', title: 'Look', status: 'running' },
      role: 'R',
    });
    expect(first).not.toContain('## Handoff from');
    const bare: Card = {
      ...chain,
      tasks: chain.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status })),
    };
    expect(
      buildTaskPrompt({
        card: bare,
        task: { id: 'c', agent: 'reviewer', title: 'Review', status: 'running' },
        role: 'R',
      }),
    ).not.toContain('## Handoff from');
  });
});

describe('buildRejectionPrompt', () => {
  it('gives the agent the comment and asks for a new handoff note', () => {
    const prompt = buildRejectionPrompt('  Use other words. ', 'repo');
    expect(prompt).toContain('rejected it with this comment:\n\nUse other words.\n');
    expect(prompt).toContain('never push');
    expect(prompt).toContain('covers all the work on this task so far');
    expect(prompt.endsWith('## Risks')).toBe(true);
  });
});

describe('buildFreshSendBackNote', () => {
  const handoffNote = { done: 'Added the button', found: 'Old CSS', left: 'Docs', risks: 'None' };

  it('briefs a fresh session on its last note, its commits and the comment, in its worktree', () => {
    const brief = { comment: ' Label the button ', attached: ['[image 1] a.png: /att/1-a.png'], handoffNote };
    const note = buildFreshSendBackNote(brief, ['abc1234 Add the button'], 'repo');
    expect(note).toContain('# Sent back: a fresh session');
    expect(note).toContain('in the same worktree, on the same branch');
    expect(note).toContain('### Done\nAdded the button\n### Found\nOld CSS\n### Left\nDocs\n### Risks\nNone');
    expect(note).toContain('## Commits on your branch, newest first\n\n- abc1234 Add the button');
    expect(note).toContain('## The send-back comment\n\nLabel the button\n\n[image 1] a.png: /att/1-a.png');
    expect(note).toContain('never push');
  });

  it('keeps the comment of an earlier fresh send-back whose session never started', () => {
    const note = buildFreshSendBackNote(
      { comment: 'Try again', attached: [], earlierComment: ' Fix finding 1 ' },
      [],
      'repo',
    );
    expect(note).toContain(
      '## An earlier send-back comment\n\nYour session for it never started, so it still stands:\n\nFix finding 1\n',
    );
    expect(note.indexOf('Fix finding 1')).toBeLessThan(note.indexOf('Try again'));
  });

  it('says when nothing is committed yet', () => {
    const note = buildFreshSendBackNote({ comment: 'Go on', attached: [] }, [], 'repo');
    expect(note).toContain('## Commits on your branch\n\nNone yet.');
    expect(note).not.toContain('Your last handoff note');
  });

  it('lists only the newest commits, and none for general work', () => {
    const many = Array.from({ length: BRIEF_COMMITS + 2 }, (_, i) => `c${String(i)} Step`);
    expect(buildFreshSendBackNote({ comment: 'x', attached: [] }, many, 'repo')).toContain('- …and 2 older');
    const general = buildFreshSendBackNote({ comment: 'x', attached: [] }, undefined, 'general');
    expect(general).toContain('in the same folder');
    expect(general).not.toContain('Commits');
    expect(general).toContain('Do not use git');
  });
});

describe('buildTaskPrompt with a port', () => {
  it('says where to start the app, and that the browser opens nothing else', () => {
    const prompt = buildTaskPrompt({ card, task, role: 'R', port: 4517 });
    expect(prompt).toContain('Your port is 4517. Your browser tools can open only http://localhost:4517');
    expect(prompt).toContain('`PORT=4517 npm run dev > "$TMPDIR/app.log" 2>&1 &`');
    expect(buildTaskPrompt({ card, task, role: 'R' })).not.toContain('Your port');
  });

  it('says to start the app with a plain & and not with nohup, which the sandbox refuses', () => {
    const prompt = buildTaskPrompt({ card, task, role: 'R', port: 4517 });
    expect(prompt).toContain('Use a plain `&`, not `nohup`: the sandbox refuses it with "can\'t detach from console".');
  });

  it('says the board frees the port when the session ends, so the agent never asks the user to', () => {
    const prompt = buildTaskPrompt({ card, task, role: 'R', port: 4517 });
    expect(prompt).toContain('Never ask the user to stop a process or free a port;');
  });
});

describe('buildFixPrompt', () => {
  it('says what to fix and asks for the final message again, with the plan edit rules when those failed', () => {
    const prompt = buildFixPrompt({ kind: 'plan_edit_invalid', message: 'The chain has no task 4' });
    expect(prompt.startsWith('The board could not read your plan edits')).toBe(true);
    expect(prompt).toContain('do not redo it');
    expect(prompt).toContain('## Plan edits');
    expect(prompt.endsWith('## Risks')).toBe(true);
    expect(buildFixPrompt({ kind: 'handoff_note_incomplete', missing: ['risks'] })).not.toContain('Plan edits');
    expect(buildFixPrompt({ kind: 'no_report' })).toContain('Write REPORT.md in this folder');
    expect(buildFixPrompt({ kind: 'merge_unfinished', base: 'main' })).toContain('`git commit --no-edit`');
    const questions = buildFixPrompt({ kind: 'questions_invalid', message: 'Ask at most 3 questions at once, not 4' });
    expect(questions.startsWith('The board could not read your questions: Ask at most 3')).toBe(true);
    expect(questions).toContain('## Questions');
  });
});

describe('buildResumePrompt', () => {
  it('tells the agent to check where it left off', () => {
    expect(buildResumePrompt('repo')).toMatch(/^You were interrupted\. Check git status[\s\S]*## Risks$/);
  });
});

describe('prompts for general work', () => {
  const general: Card = { ...card, work: { kind: 'general' } };

  it('works in the card’s folder without git and asks for REPORT.md, overriding the role', () => {
    const prompt = buildTaskPrompt({ card: general, task, role: 'Run the tests and commit.' });
    expect(prompt).toContain('# Working without a repo');
    expect(prompt).toContain('do not commit, do not use git');
    expect(prompt).toContain('REPORT.md');
    expect(prompt).not.toContain('on the current branch');
  });

  it('keeps rejected and interrupted work in the folder, not in git', () => {
    expect(buildRejectionPrompt('More', 'general')).toContain('updating the files in this folder');
    expect(buildResumePrompt('general')).toMatch(/^You were interrupted\. Check the files you already wrote/);
  });
});

describe('buildTaskPrompt around a checkpoint', () => {
  const note = { done: 'A prototype', found: 'Safari breaks drag', left: 'Build it', risks: 'None' };
  const chainOf = (then: 'fresh' | 'continue', passed: boolean): Card => ({
    ...card,
    tasks: [
      {
        id: 'p',
        agent: 'prototyper',
        title: 'Prototype',
        status: passed ? 'done' : 'running',
        checkpoint: then,
        branch: 'task/p',
        ...(passed ? { handoffNote: note, checkpointPassed: { note: 'Go with B', recordBranch: 'task/p' } } : {}),
      },
      { id: 'b', agent: 'builder', title: 'Build', status: passed ? 'running' : 'pending' },
    ],
  });
  const prompt = (c: Card, id: string) =>
    buildTaskPrompt({ card: c, task: c.tasks.find((t) => t.id === id) ?? task, role: 'Role' });

  it('asks the checkpoint task to say how to run its work, since the card stops after it', () => {
    expect(prompt(chainOf('fresh', false), 'p')).toContain('the card stops so the user can try your work');
    expect(prompt(chainOf('fresh', false), 'p')).toContain(
      'the form Try it: `<command>`, holding a single shell command',
    );
    expect(prompt(chainOf('fresh', true), 'b')).not.toContain('the card stops');
  });

  it('asks a checkpoint agent that changes no files for options to pick from, not a Try it command', () => {
    const c = chainOf('fresh', false);
    const [first] = c.tasks;
    if (!first) throw new Error('no tasks');
    const readOnly = buildTaskPrompt({ card: c, task: first, role: 'Role', changesFiles: false });
    expect(readOnly).toContain('the card stops so the user can pick from your options');
    expect(readOnly).not.toContain('Try it: `<command>`');
    expect(buildTaskPrompt({ card: c, task: first, role: 'Role', changesFiles: true })).toContain(
      'Try it: `<command>`',
    );
  });

  it('gives the next task the user’s decision and, after a fresh checkpoint, the record branch to read', () => {
    const fresh = prompt(chainOf('fresh', true), 'b');
    expect(fresh).toContain('The user, at this checkpoint: Go with B');
    expect(fresh).toContain('starts fresh from the default branch');
    expect(fresh).toContain('`git log -p task/p`');
    const continuing = prompt(chainOf('continue', true), 'b');
    expect(continuing).toContain('Your branch starts from the work of the tasks before you.');
    expect(continuing).not.toContain('fresh');
  });

  it('lists the files the user added to the checkpoint note under it, when it knows where they are kept', () => {
    const c = chainOf('fresh', true);
    const [first, second] = c.tasks;
    if (!first || !second) throw new Error('no tasks');
    const shot = { number: 2, name: 'pick.png', mediaType: 'image/png', size: 9 };
    const withFiles: Card = {
      ...c,
      tasks: [{ ...first, checkpointPassed: { note: 'Like [image 2]', attachments: [shot] } }, second],
    };
    const build = (folder?: string) =>
      buildTaskPrompt({
        card: withFiles,
        task: second,
        role: 'Role',
        ...(folder ? { attachmentsFolder: folder } : {}),
      });
    expect(build('/att')).toContain('The user, at this checkpoint: Like [image 2]\nThe note points at these files');
    expect(build('/att')).toContain('[image 2] pick.png: /att/2-pick.png');
    expect(build()).not.toContain('pick.png');
    const plain = buildTaskPrompt({ card: c, task: second, role: 'Role', attachmentsFolder: '/att' });
    expect(plain).not.toContain('The note points at these files');
  });

  it('reads the branch from the task when no record was kept, and says nothing of branches for general work', () => {
    const c = chainOf('fresh', true);
    const [first, second] = c.tasks;
    if (!first || !second) throw new Error('no tasks');
    const noRecord: Card = { ...c, tasks: [{ ...first, checkpointPassed: { note: 'B' } }, second] };
    expect(prompt(noRecord, 'b')).toContain('`git log -p task/p`');
    const general = prompt({ ...chainOf('fresh', false), work: { kind: 'general' } }, 'p');
    expect(general).toContain('the card stops');
    expect(general).not.toContain('branch starts');
    const bare = { id: 'p', agent: 'prototyper', title: 'P', status: 'done', checkpoint: 'fresh' } as const;
    const noBranch: Card = { ...c, tasks: [{ ...bare, handoffNote: note, checkpointPassed: { note: 'B' } }, second] };
    expect(prompt(noBranch, 'b')).toContain('`git log -p `');
  });
});

describe('buildSendBackNote', () => {
  it('gives the comment, and its files when there are any', () => {
    expect(buildSendBackNote(' Use C ')).toBe(
      '# Comment from the user\n\nThe user sent this task back before it started, with this comment:\n\nUse C',
    );
    expect(buildSendBackNote('See [file 1]', ['[file 1] a.txt: /a/1-a.txt'])).toMatch(
      /See \[file 1\]\n\n\[file 1\] a.txt: \/a\/1-a.txt$/,
    );
  });
});
