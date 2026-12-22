import type { CardWork, TemplateView } from '@agent-board/events';
import { attachmentLines, attachmentPaths, goalAttachments } from './attachments.js';
import type { Card, CheckpointPassed, SendBackBrief, Task } from './card.js';
import { checkpointThen } from './checkpoint.js';
import { whatToFix, type FixableFailure } from './fix.js';
import { PLAN_EDIT_INSTRUCTIONS } from './plan-edits.js';
import { QUESTION_INSTRUCTIONS } from './questions.js';
import { projectSection, type PromptProject } from './project-prompt.js';
import { settingsInstructions, type SettingsChoices } from './project-setup.js';
import { reviewInstructions, strictnessOf } from './review-steps.js';
import { cardInstructions, openCardLines, type CardsKind } from './ticket-cards.js';

/**
 * The prompt a task's session starts with: the agent's role, the card's goal, the chain with this task's
 * place in it, the handoff notes of the tasks before it, and how to end.
 */
export function buildTaskPrompt(input: {
  card: Card;
  task: Task;
  role: string;
  /** The card's project, with the check the server runs after each task that commits, when it has one. */
  project?: PromptProject;
  /** The task's own port, when its tool servers include a browser held to it. */
  port?: number;
  /** The card's attachment folder, where the files of the goal and of checkpoint notes are kept. */
  attachmentsFolder?: string;
  /** The templates a proposed card may take, for an agent that proposes cards; absent for every other agent. */
  cardTemplates?: readonly Pick<TemplateView, 'name' | 'summary'>[];
  /** What those cards are: tickets when absent. */
  cardsKind?: CardsKind;
  /** For an agent proposing findings: the card's project starts them at once, without the user. */
  findingsStart?: boolean;
  /** For an agent proposing findings: the project's cards not yet Done, which it must not propose again. */
  openCards?: readonly { title: string; goal: string }[];
  /** Whether the agent can change files; one that cannot has nothing to run, so it gives no Try it. True when absent. */
  changesFiles?: boolean;
  /** Whether the agent reports findings, which it sorts at its task's strictness. */
  reviews?: boolean;
  /** For the last task of a card that sets up its project: what it may propose for the project's settings. */
  settingsChoices?: SettingsChoices;
}): string {
  const { card, task, role, project, port, attachmentsFolder } = input;
  const changesFiles = input.changesFiles ?? true;
  const chain = card.tasks.length > 1 ? chainSection(card, task, attachmentsFolder) : [];
  return [
    role.trim(),
    '',
    ...(project ? projectSection(project, card.work.kind === 'repo') : []),
    `# Card: ${card.title}`,
    '',
    card.goal.trim(),
    '',
    ...(attachmentsFolder === undefined ? [] : attachmentLines(goalAttachments(card), attachmentsFolder)),
    ...chain,
    `You are the ${task.agent} for this card.`,
    ...WORKPLACE[card.work.kind],
    ...(port === undefined ? [] : portLines(port)),
    ...checkpointLines(card, task, changesFiles),
    '',
    ...QUESTION_INSTRUCTIONS,
    '',
    ...HANDOFF_INSTRUCTIONS,
    '',
    ...(input.reviews === true ? [...reviewInstructions(strictnessOf(card, task)), ''] : []),
    ...REPLY_INSTRUCTIONS,
    ...(card.tasks.length > 1 ? ['', ...PLAN_EDIT_INSTRUCTIONS] : []),
    ...proposalSections(input),
  ].join('\n');
}

/** How the task may propose cards, and the project's settings, when it may. */
type ProposalInput = Parameters<typeof buildTaskPrompt>[0];

function proposalSections(
  input: Pick<ProposalInput, 'cardTemplates' | 'cardsKind' | 'findingsStart' | 'openCards' | 'settingsChoices'>,
): string[] {
  const { cardTemplates, openCards, settingsChoices } = input;
  return [
    ...(cardTemplates === undefined
      ? []
      : ['', ...cardInstructions(cardTemplates, input.cardsKind, input.findingsStart)]),
    ...(openCards === undefined ? [] : ['', ...openCardLines(openCards)]),
    ...(settingsChoices === undefined ? [] : ['', ...settingsInstructions(settingsChoices)]),
  ];
}

function chainSection(card: Card, task: Task, folder: string | undefined): string[] {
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
    const decision = t.checkpointPassed ? decisionLines(t.checkpointPassed, folder) : [];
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

/** What the user said at a checkpoint, with the files they added to it and where each is kept. */
function decisionLines(passed: CheckpointPassed, folder: string | undefined): string[] {
  const files = passed.attachments ?? [];
  const listed =
    folder === undefined || files.length === 0
      ? []
      : [
          'The note points at these files by their labels. Open each one with your Read tool (it shows pictures too).',
          'They are read-only: copy one into your working folder only if the task needs it.',
          ...attachmentPaths(files, folder),
        ];
  return [`The user, at this checkpoint: ${passed.note}`, ...listed, ''];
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

/** Where the task's app runs, the only place its browser may open. */
function portLines(port: number): string[] {
  const at = `http://localhost:${String(port)}`;
  return [
    `Your port is ${String(port)}. Your browser tools can open only ${at} and http://127.0.0.1:${String(port)}.`,
    `To look at the app, start it from your working folder on port ${String(port)}, in the background with its output`,
    `sent to a file outside that folder (for example \`PORT=${String(port)} npm run dev > "$TMPDIR/app.log" 2>&1 &\`),`,
    'then wait until it answers.',
    'Use a plain `&`, not `nohup`: the sandbox refuses it with "can\'t detach from console".',
    'Leave it running: whenever your session ends, a question included, the board stops all you started, so the port',
    'is free when the answers bring you back. Never ask the user to stop a process or free a port; to restart the app',
    'another way when you cannot stop it, ask a question recommending "Go on", and start it anew when you resume.',
  ];
}

/**
 * What a checkpoint means for this task: its own work stops the card for the user to try, or for repo work, where
 * its branch starts. After a fresh checkpoint it starts from the default branch and may only read the checkpoint's.
 */
function checkpointLines(card: Card, task: Task, changesFiles: boolean): string[] {
  const stop = stopLines(card, task, changesFiles);
  if (card.work.kind === 'general') return stop;
  if (task.updatesFrom !== undefined) return conflictLines(task.updatesFrom);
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

/** For a checkpoint task with tasks still to run after it: how to end, since the card stops for the user. */
function stopLines(card: Card, task: Task, changesFiles: boolean): string[] {
  const own = card.tasks.some((t) => t.status === 'pending' && t.id !== task.id) && task.checkpoint !== undefined;
  if (!own) return [];
  return [changesFiles ? TRY_IT : PICK_AN_OPTION];
}

const COMMIT = 'Commit your work to it when done. Never push.';

const TRY_IT =
  'When you finish, the card stops so the user can try your work. End the Done part of your handoff note with ' +
  'one line of the form Try it: `<command>`, holding a single shell command that, run from the root of your ' +
  'working folder, starts or opens your work.';

/** For a checkpoint agent that changes no files: there is nothing to run, so the user picks from its options. */
const PICK_AN_OPTION =
  'When you finish, the card stops so the user can pick from your options. Do not give a Try it command: you ' +
  'change no files, so there is nothing to run.';

/**
 * The job of a task added to a Done card whose pull request conflicts with its base: merge the base in and resolve
 * the conflicts, keeping both sides, without redoing the card's work.
 */
function conflictLines(base: string): string[] {
  return [
    `The card's work was approved and its pull request opened, but it now conflicts with ${base}. Your branch holds`,
    'that approved work. Do not redo or extend it: your only job is to bring it up to date.',
    `The server has already started \`git merge origin/${base}\` in your worktree; do not fetch, pull or merge again.`,
    `Run \`git status\`. Resolve every conflicted file so that both the card's change and what landed on ${base}`,
    'keep working, `git add` it, then finish the merge with `git commit --no-edit`. If no merge is in progress, it',
    "merged cleanly. Then run the project's checks and commit fixes for what the merge broke. Never push.",
    'Some files, such as those under .claude/, may be read-only to you: if one of them conflicts, say so in the',
    'Left part of your handoff note.',
  ];
}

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
  'Run every command whose result you need in the foreground, with a timeout long enough for it to finish. Your',
  'session ends with your first final message, so a command left running in the background is cut off and its',
  'result lost.',
  'End your final message with a handoff note under exactly these four headings, each with real content. Only these',
  'four parts reach the tasks after you and the user: anything you write above them is lost, so put your result',
  '(a plan, a review, what you found) in them and never point to "the plan above".',
  '## Done',
  '## Found',
  '## Left',
  '## Risks',
];

/**
 * How an agent suggests replies for the user's review, for its first prompt only: a session sent back or resumed
 * still has it. Kept to one optional section so a note without it reads as before.
 */
const REPLY_INSTRUCTIONS = [
  'After the note you may add a "## Replies" section: up to 3 whole replies the user might give when the card',
  'stops for them after you, one per line, each starting with "approve:" or "send back:" (at a checkpoint also',
  '"stop:"), e.g. "- send back: Cap the retries at 5 and test the fifth". The user can send any of them in one click.',
];

/** The input a rejected task's session continues with; `attached` lists the comment's files, from `attachmentLines`. */
export function buildRejectionPrompt(
  comment: string,
  work: CardWork['kind'],
  attached: readonly string[] = [],
): string {
  return [
    'The user reviewed your work and rejected it with this comment:',
    '',
    comment.trim(),
    '',
    ...attached,
    KEEP_WORK[work].reject,
    'Your new handoff note replaces the last one, so it covers all the work on this task so far, not only this change.',
    '',
    ...HANDOFF_INSTRUCTIONS,
  ].join('\n');
}

/** How many of the branch's commits a fresh session's brief lists; it says how many more there are. */
export const BRIEF_COMMITS = 30;

/**
 * What follows the first prompt of a task a send-back starts in a fresh session, in the worktree it already worked
 * in: its last handoff note, the commits it already made on its branch (`commits`, newest first, one
 * line each; repo work only) and the send-back's comment. The agent reads again the code it needs.
 */
export function buildFreshSendBackNote(
  brief: SendBackBrief,
  commits: readonly string[] | undefined,
  work: CardWork['kind'],
): string {
  const note = brief.handoffNote;
  const last = note
    ? ['## Your last handoff note', '', '### Done', note.done, '### Found', note.found, '### Left', note.left]
    : [];
  const risks = note ? ['### Risks', note.risks, ''] : [];
  return [
    '# Sent back: a fresh session',
    '',
    'You worked on this task before, in an earlier session, and it was sent back with the comment below. This is',
    `a fresh session ${work === 'repo' ? 'in the same worktree, on the same branch' : 'in the same folder'}: the`,
    'work you did is there, but not the conversation. Read again only the code and files you need for the comment.',
    '',
    ...last,
    ...risks,
    ...(commits === undefined ? [] : commitLines(commits)),
    ...(brief.earlierComment === undefined
      ? []
      : [
          '## An earlier send-back comment',
          '',
          'Your session for it never started, so it still stands:',
          '',
          brief.earlierComment.trim(),
          '',
        ]),
    '## The send-back comment',
    '',
    brief.comment.trim(),
    '',
    ...(brief.attached.length === 0 ? [] : [...brief.attached, '']),
    KEEP_WORK[work].reject,
    'Your new handoff note replaces the last one, so it covers all the work on this task so far, not only this change.',
  ].join('\n');
}

function commitLines(commits: readonly string[]): string[] {
  if (commits.length === 0) return ['## Commits on your branch', '', 'None yet.', ''];
  const more = commits.length - BRIEF_COMMITS;
  return [
    '## Commits on your branch, newest first',
    '',
    ...commits.slice(0, BRIEF_COMMITS).map((c) => `- ${c}`),
    ...(more > 0 ? [`- …and ${String(more)} older`] : []),
    '',
  ];
}

/**
 * What follows the first prompt of a task the user stopped before it started and then sent back: its comment, with
 * `attached` listing the comment's files.
 */
export function buildSendBackNote(comment: string, attached: readonly string[] = []): string {
  return ['# Comment from the user', '', 'The user sent this task back before it started, with this comment:', '']
    .concat([comment.trim(), ...(attached.length === 0 ? [] : ['', ...attached])])
    .join('\n');
}

/**
 * The input a task's session continues with when its agent has to fix its final message. Its work stands; only
 * the message, or for general work REPORT.md, is written again.
 */
export function buildFixPrompt(reason: FixableFailure): string {
  const redo = FIX_REDO[reason.kind] ?? 'Your work stands; do not redo it. Write your whole final message again.';
  const planEdits = reason.kind === 'plan_edit_invalid' ? ['', ...PLAN_EDIT_INSTRUCTIONS] : [];
  const questions = reason.kind === 'questions_invalid' ? ['', ...QUESTION_INSTRUCTIONS] : [];
  return [whatToFix(reason), redo, ...planEdits, ...questions, '', ...HANDOFF_INSTRUCTIONS].join('\n');
}

/** What to do again for a failure that needs more than the final message written again. */
const FIX_REDO: Partial<Record<FixableFailure['kind'], string>> = {
  cards_invalid:
    'Your work stands; do not redo it. Write your whole final message again: your handoff note, then the "## Cards" ' +
    'section as your first instructions describe it.',
  no_report: 'Write REPORT.md in this folder from the work you already did, then end with your handoff note again.',
  merge_unfinished:
    'Check `git status`: resolve every conflicted file, `git add` it, and `git commit --no-edit` to finish the ' +
    'merge. If git cannot write a file, say which in the Left part of your handoff note. Then end with your ' +
    'handoff note again.',
};

/** The input an interrupted task's session continues with. A cut-off tool call is not run again. */
export function buildResumePrompt(work: CardWork['kind']): string {
  return [KEEP_WORK[work].resume, '', ...HANDOFF_INSTRUCTIONS].join('\n');
}
