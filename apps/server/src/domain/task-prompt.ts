import type { Card, Task } from './card.js';
import { PLAN_EDIT_INSTRUCTIONS } from './plan-edits.js';

/**
 * The prompt a task's session starts with: the agent's role, the card's goal, the chain with this task's
 * place in it, the handoff notes of the tasks before it, and how to end.
 */
export function buildTaskPrompt(input: { card: Card; task: Task; role: string }): string {
  const { card, task, role } = input;
  const chain = card.tasks.length > 1 ? chainSection(card, task) : [];
  return [
    role.trim(),
    '',
    `# Card: ${card.title}`,
    '',
    card.goal.trim(),
    '',
    ...chain,
    `You are the ${task.agent} for this card. Work only in the current directory, on the current branch.`,
    'Your branch starts from the work of the tasks before you. Commit your work to it when done. Never push.',
    '',
    ...HANDOFF_INSTRUCTIONS,
    ...(card.tasks.length > 1 ? ['', ...PLAN_EDIT_INSTRUCTIONS] : []),
  ].join('\n');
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
    return [
      `## Handoff from ${t.agent}: ${t.title}`,
      '',
      `Done: ${note.done}`,
      `Found: ${note.found}`,
      `Left: ${note.left}`,
      `Risks: ${note.risks}`,
      '',
    ];
  });
  return ['# Chain', '', ...lines, '', ...notes];
}

const HANDOFF_INSTRUCTIONS = [
  'End your final message with a handoff note under exactly these four headings, each with real content:',
  '## Done',
  '## Found',
  '## Left',
  '## Risks',
];

/** The input a rejected task's session continues with. */
export function buildRejectionPrompt(comment: string): string {
  return [
    'The user reviewed your work and rejected it with this comment:',
    '',
    comment.trim(),
    '',
    'Address the comment, commit the changes to the current branch, and never push.',
    'Your new handoff note replaces the last one, so it covers all the work on this task so far, not only this change.',
    '',
    ...HANDOFF_INSTRUCTIONS,
  ].join('\n');
}

/** The input an interrupted task's session continues with. A cut-off tool call is not run again. */
export function buildResumePrompt(): string {
  return [
    'You were interrupted. Check git status and the files you already wrote, then continue the original task.',
    '',
    ...HANDOFF_INSTRUCTIONS,
  ].join('\n');
}
