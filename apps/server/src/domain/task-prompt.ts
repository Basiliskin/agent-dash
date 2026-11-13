import type { Card, Task } from './card.js';

/** The prompt a task's session starts with: the agent's role, the card's goal, and how to end. */
export function buildTaskPrompt(input: { card: Card; task: Task; role: string }): string {
  const { card, task, role } = input;
  return [
    role.trim(),
    '',
    `# Card: ${card.title}`,
    '',
    card.goal.trim(),
    '',
    `You are the ${task.agent} for this card. Work only in the current directory, on the current branch.`,
    'Commit your work to the current branch when it is done. Never push.',
    '',
    ...HANDOFF_INSTRUCTIONS,
  ].join('\n');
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
