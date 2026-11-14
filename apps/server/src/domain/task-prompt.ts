import type { CardWork, ProjectFields } from '@agent-board/events';
import type { Card, Task } from './card.js';
import { checkpointThen } from './checkpoint.js';
import { whatToFix, type FixableFailure } from './fix.js';
import { PLAN_EDIT_INSTRUCTIONS } from './plan-edits.js';

/**
 * The prompt a task's session starts with: the agent's role, the card's goal, the chain with this task's
 * place in it, the handoff notes of the tasks before it, and how to end.
 */
export function buildTaskPrompt(input: { card: Card; task: Task; role: string; project?: ProjectFields }): string {
  const { card, task, role, project } = input;
  const chain = card.tasks.length > 1 ? chainSection(card, task) : [];
  return [
    role.trim(),
    '',
    ...(project ? projectSection(project) : []),
    `# Card: ${card.title}`,
    '',
    card.goal.trim(),
    '',
    ...chain,
    `You are the ${task.agent} for this card.`,
    ...WORKPLACE[card.work.kind],
    ...checkpointLines(card, task),
    '',
    ...HANDOFF_INSTRUCTIONS,
    ...(card.tasks.length > 1 ? ['', ...PLAN_EDIT_INSTRUCTIONS] : []),
  ].join('\n');
}

/** The project the card belongs to, with its description as background. */
function projectSection(project: ProjectFields): string[] {
  return [`# Project: ${project.name}`, '', ...(project.description === '' ? [] : [project.description, ''])];
}

function chainSection(card: Card, task: Task): string[] {
  const lines = card.tasks.map((t, i) => {
    const mark = t.id === task.id ? ' ← you' : t.status === 'pending' ? '' : ` (${t.status})`;
    return `${String(i + 1)}. ${t.agent}: ${t.title}${mark}`;
  });
  const before = card.tasks
    .slice(
      0,
      card.tasks.findIndex((t) => t.id === task.id),
    )
    .filter((t) => t.status === 'done');
  const notes = before.flatMap((t) => {
    const note = t.handoffNote;
    if (!note) return [];
    const decision = t.checkpointPassed ? [`The user, at this checkpoint: ${t.checkpointPassed.note}`, ''] : [];
    return [
      `## Handoff from ${t.agent}: ${t.title}`,
      '',
      `Done: ${note.done}`,
      `Found: ${note.found}`,
      `Left: ${note.left}`,
      `Risks: ${note.risks}`,
      '',
      ...decision,
    ];
  });
  return ['# Chain', '', ...lines, '', ...notes];
}

/** Where and how the task works. General work's lines override any code-specific lines in the agent's role. */
const WORKPLACE: Record<CardWork['kind'], readonly string[]> = {
  repo: ['Work only in the current directory, on the current branch.'],
  general: [
    '',
    '# Working without a repo',
    '',
    'This card has no repo and no git: do not commit, do not use git. These rules override anything above',
    'about code, branches, tests or commits.',
    'Work only in the current directory, the card’s folder. Any input files are already in it, and the tasks',
    'before you worked in the same folder, so build on what is there.',
    'Put the answer for the user in REPORT.md in this folder, in Markdown. Other files you make stay beside it.',
    'When the last task of the chain ends, REPORT.md must hold the complete answer, or the task fails.',
  ],
};

/**
 * What a checkpoint means for this task: its own work stops the card for the user to try, or for repo work, where
 * its branch starts. After a fresh checkpoint it starts from the default branch and may only read the checkpoint's.
 */
function checkpointLines(card: Card, task: Task): string[] {
  const own = card.tasks.some((t) => t.status === 'pending' && t.id !== task.id) && task.checkpoint !== undefined;
  const stop = own
    ? [
        'When you finish, the card stops so the user can try your work. End the Done part of your handoff note with ' +
          'one line of the form Try it: `<command>`, holding a single shell command that, run from the root of your ' +
          'working folder, starts or opens your work.',
      ]
    : [];
  if (card.work.kind === 'general') return stop;
  const last = card.tasks
    .slice(
      0,
      card.tasks.findIndex((t) => t.id === task.id),
    )
    .reverse()
    .find((t) => t.status === 'done');
  if (!last || checkpointThen(card, last) !== 'fresh') {
    return [`Your branch starts from the work of the tasks before you. ${COMMIT}`, ...stop];
  }
  const branch = last.checkpointPassed?.recordBranch ?? last.branch ?? '';
  return [
    `Your branch starts fresh from the default branch, not from the work of the tasks before you. ${COMMIT}`,
    `The ${last.agent}'s work before the checkpoint is kept on branch ${branch}. Read it with git (for example`,
    `\`git log -p ${branch}\`) to learn from it, then build the change properly on your branch instead of copying it.`,
    ...stop,
  ];
}

const COMMIT = 'Commit your work to it when done. Never push.';

/** How to keep the work after a rejection or an interruption. */
const KEEP_WORK: Record<CardWork['kind'], { reject: string; resume: string }> = {
  repo: {
    reject: 'Address the comment, commit the changes to the current branch, and never push.',
    resume: 'You were interrupted. Check git status and the files you already wrote, then continue the original task.',
  },
  general: {
    reject: 'Address the comment by updating the files in this folder, REPORT.md above all. Do not use git.',
    resume: 'You were interrupted. Check the files you already wrote in this folder, then continue the original task.',
  },
};

const HANDOFF_INSTRUCTIONS = [
  'End your final message with a handoff note under exactly these four headings, each with real content:',
  '## Done',
  '## Found',
  '## Left',
  '## Risks',
];

/** The input a rejected task's session continues with. */
export function buildRejectionPrompt(comment: string, work: CardWork['kind']): string {
  return [
    'The user reviewed your work and rejected it with this comment:',
    '',
    comment.trim(),
    '',
    KEEP_WORK[work].reject,
    'Your new handoff note replaces the last one, so it covers all the work on this task so far, not only this change.',
    '',
    ...HANDOFF_INSTRUCTIONS,
  ].join('\n');
}

/**
 * The input a task's session continues with when its agent has to fix its final message. Its work stands; only
 * the message, or for general work REPORT.md, is written again.
 */
export function buildFixPrompt(reason: FixableFailure): string {
  const redo =
    reason.kind === 'no_report'
      ? 'Write REPORT.md in this folder from the work you already did, then end with your handoff note again.'
      : 'Your work stands; do not redo it. Write your whole final message again.';
  const planEdits = reason.kind === 'plan_edit_invalid' ? ['', ...PLAN_EDIT_INSTRUCTIONS] : [];
  return [whatToFix(reason), redo, ...planEdits, '', ...HANDOFF_INSTRUCTIONS].join('\n');
}

/** The input an interrupted task's session continues with. A cut-off tool call is not run again. */
export function buildResumePrompt(work: CardWork['kind']): string {
  return [KEEP_WORK[work].resume, '', ...HANDOFF_INSTRUCTIONS].join('\n');
}
