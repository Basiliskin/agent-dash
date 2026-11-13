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
    'End your final message with a handoff note under exactly these four headings, each with real content:',
    '## Done',
    '## Found',
    '## Left',
    '## Risks',
  ].join('\n');
}
