import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { finishTask } from './chain.js';
import { killTask } from './control.js';
import { HANDOFF, PROTOTYPE, RULES, asked, context, laterContext, runningCard } from './fixtures.test.js';
import { atCheckpoint } from './checkpoint.js';
import { fixableTask } from './fix.js';
import {
  MAX_QUESTIONS,
  QUESTION_INSTRUCTIONS,
  answerQuestions,
  askQuestions,
  askingTask,
  buildAnswersPrompt,
  killAskingTask,
  readQuestions,
  requireNoQuestions,
} from './questions.js';
import { rejectsTo, reviewedTask } from './review.js';

const ASK = [
  'I looked at the menu code first.',
  '',
  '## Questions',
  '1. Should the sidebar start slim? For example, only icons until you hover.',
  '   Recommended: No, start wide.',
  '2. **Which widths matter?**',
  '   For example 1440 and 820.',
  '   **Recommended:** 1440, 1100 and 820,',
  '   in that order.',
].join('\n');

const succeeded = (resultText: string) => ({ kind: 'succeeded', resultText }) as const;

/** A card whose builder asked the two questions of ASK after running for 5 minutes. */
function askingCard() {
  return finishTask(runningCard(), succeeded(ASK), laterContext(), { ...RULES, runMs: 300_000 });
}

describe('readQuestions', () => {
  it('reads each question with the answer it recommends, in the forms agents write them', () => {
    expect(readQuestions(ASK)).toEqual({
      ok: true,
      questions: [
        {
          text: 'Should the sidebar start slim? For example, only icons until you hover.',
          recommended: 'No, start wide.',
        },
        {
          text: '**Which widths matter?**\nFor example 1440 and 820.',
          recommended: '1440, 1100 and 820,\nin that order.',
        },
      ],
    });
    expect(readQuestions('## Questions\n- Dark mode too?\n  ➡️ Recommended answer: yes\n## Done\nx')).toEqual({
      ok: true,
      questions: [{ text: 'Dark mode too?', recommended: 'yes' }],
    });
  });

  it('reads up to two other answers under the recommended one, each starting at an "Or:" line', () => {
    const text = [
      '## Questions',
      '1. Which columns go in the CSV?',
      '   Recommended: Title, column and cost',
      '   Or: Every field',
      '   on the card',
      '   - **Or:** Title only',
      '   Or: Title, column and cost',
      '   Or:',
      '   Or: Nothing',
      '2. Done cards too?',
      '   Recommended: Yes',
    ].join('\n');
    expect(readQuestions(text)).toEqual({
      ok: true,
      questions: [
        {
          text: 'Which columns go in the CSV?',
          recommended: 'Title, column and cost',
          alternatives: ['Every field\non the card', 'Title only'],
        },
        { text: 'Done cards too?', recommended: 'Yes' },
      ],
    });
    expect(QUESTION_INSTRUCTIONS.join(' ')).toContain('"Or: <another answer>"');
  });

  it('asks nothing without the section, or with None in it', () => {
    expect(readQuestions(HANDOFF)).toEqual({ ok: true, questions: [] });
    expect(readQuestions('## Questions\nNone.\n\n## Done\nx')).toEqual({ ok: true, questions: [] });
    expect(readQuestions('## Questions\n')).toEqual({ ok: true, questions: [] });
  });

  it('cannot read too many questions, or one without its recommended answer', () => {
    const many = ['## Questions', ...[1, 2, 3, 4].map((n) => `${String(n)}. Q${String(n)}?\nRecommended: a`)];
    expect(readQuestions(many.join('\n'))).toEqual({
      ok: false,
      message: `Ask at most ${String(MAX_QUESTIONS)} questions at once, not 4`,
    });
    expect(readQuestions('## Questions\n1. Which colour?')).toEqual({
      ok: false,
      message: 'The question "Which colour?" has no recommended answer',
    });
    expect(readQuestions('## Questions\n1. Which colour?\nRecommended:')).toMatchObject({ ok: false });
    expect(readQuestions('## Questions\nRecommended: blue')).toMatchObject({ ok: false });
  });
});

describe('asking', () => {
  it('keeps the task waiting on answers, its run time counted, and stops the card for them', () => {
    const { card, events } = askingCard();
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'asking', ranMs: 300_000 });
    expect(card.tasks[0]?.questions).toHaveLength(2);
    expect(card.tasks[0]).not.toHaveProperty('handoffNote');
    expect(events).toMatchObject([
      { type: 'task.asked', from: 'running', to: 'asking', actor: { kind: 'agent', agent: 'builder' }, ranMs: 300_000 },
      { type: 'card.review_requested', reason: { kind: 'questions', taskId: card.tasks[0]?.id } },
    ]);
    expect(askingTask(card)?.questions).toHaveLength(2);
    const lost: Card = { ...card, tasks: card.tasks.map((t) => ({ ...t, status: 'asking' })) };
    delete (lost.tasks[0] as { questions?: unknown }).questions;
    expect(() => askingTask(lost)).toThrow('its questions are missing');
    const noTime = finishTask(runningCard(), succeeded(ASK), laterContext(), RULES).card;
    expect(noTime.tasks[0]?.ranMs).toBe(0);
  });

  it('asks the agent to fix questions the board cannot read, once, then fails the task', () => {
    const bad = succeeded('## Questions\n1. Which colour?');
    const first = finishTask(runningCard(), bad, laterContext(), RULES);
    expect(first.events).toMatchObject([
      { type: 'task.fix_requested', reason: { kind: 'questions_invalid', message: expect.any(String) as string } },
    ]);
    const second = finishTask(asked(runningCard()), bad, laterContext(), RULES);
    expect(second.card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'questions_invalid' } });
  });

  it('takes no review decision while the agent waits on answers', () => {
    const { card } = askingCard();
    expect(() => reviewedTask(card)).toThrow('waits on your answers');
    expect(rejectsTo(card, () => true)).toBeUndefined();
    expect(fixableTask(card)).toBeUndefined();
    expect(() => {
      requireNoQuestions(card, 'approve');
    }).toThrow('Cannot approve card');
    expect(() => {
      requireNoQuestions(runningCard(), 'approve');
    }).not.toThrow();
    const checkpoint = finishTask(runningCard(PROTOTYPE), succeeded(ASK), laterContext(), RULES).card;
    expect(atCheckpoint(checkpoint)).toBeUndefined();
  });
});

describe('answerQuestions', () => {
  it('continues the asking task in its own session with an answer to each question', () => {
    const asking = askingCard().card;
    const { card, events, task, answered } = answerQuestions(asking, [' No ', 'Only 1440'], context());
    expect(card.column).toBe('running');
    expect(task).toMatchObject({ status: 'running', sessionId: 'session-1', ranMs: 300_000 });
    expect(card.tasks[0]).not.toHaveProperty('questions');
    expect(answered).toEqual([
      { question: 'Should the sidebar start slim? For example, only icons until you hover.', answer: 'No' },
      { question: '**Which widths matter?**\nFor example 1440 and 820.', answer: 'Only 1440' },
    ]);
    expect(events).toMatchObject([
      {
        type: 'card.questions_answered',
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'running',
        answers: answered,
      },
      { type: 'task.resumed', from: 'asking', to: 'running', sessionId: 'session-1' },
    ]);
  });

  it('needs one non-empty answer for each question, on a card that waits on them', () => {
    const asking = askingCard().card;
    expect(() => answerQuestions(asking, ['Only one'], context())).toThrow('Answer each of the 2 questions');
    expect(() => answerQuestions(asking, ['a', ' '], context())).toThrow('Answer each of the 2 questions');
    expect(() => answerQuestions(runningCard(), ['a'], context())).toThrow('Cannot answer the questions of card');
    const done = finishTask(runningCard(), succeeded(HANDOFF), laterContext(), RULES).card;
    expect(() => answerQuestions(done, ['a'], context())).toThrow('has no questions waiting on answers');
  });
});

describe('killing a task that asks', () => {
  it('fails it and keeps the card in Needs review, now waiting on the failed task', () => {
    const { card, events } = killTask(askingCard().card, context());
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'stopped_by_user' } });
    expect(card.tasks[0]).not.toHaveProperty('questions');
    expect(events).toMatchObject([
      { type: 'task.killed', from: 'asking', to: 'failed' },
      { type: 'card.review_requested', from: 'needs_review', reason: { kind: 'task_failed' } },
    ]);
    const done = finishTask(runningCard(), succeeded(HANDOFF), laterContext(), RULES).card;
    expect(() => killTask(done, context())).toThrow('Cannot kill card');
  });
});

describe('buildAnswersPrompt and QUESTION_INSTRUCTIONS', () => {
  it('gives the agent each question with its answer, and says how to ask', () => {
    const prompt = buildAnswersPrompt([{ question: 'Slim?', answer: 'No' }]);
    expect(prompt).toContain('1. Slim?\nAnswer: No\n');
    expect(prompt).toContain('ask again the');
    expect(QUESTION_INSTRUCTIONS.join(' ')).toContain('"Recommended: <the answer you would pick>"');
  });

  it('lists the answers’ files after the answers', () => {
    const prompt = buildAnswersPrompt(
      [{ question: 'Slim?', answer: 'Like [image 3]' }],
      ['[image 3] a.png: /a/3-a.png'],
    );
    expect(prompt).toContain('Answer: Like [image 3]\n\n[image 3] a.png: /a/3-a.png\n');
  });
});

describe('askQuestions and killAskingTask', () => {
  it('adds the run to the time the task already ran, and refuses a kill outside Needs review', () => {
    const task = { ...runningCard().tasks[0], ranMs: 1000 } as Card['tasks'][number];
    const { task: waiting, event } = askQuestions(task, [{ text: 'Slim?', recommended: 'No' }], -5);
    expect(waiting).toMatchObject({ status: 'asking', ranMs: 1000 });
    expect(event('c1', context())).toMatchObject({ type: 'task.asked', cardId: 'c1', ranMs: 1000 });
    expect(() => killAskingTask(runningCard(), waiting, context())).toThrow('Cannot kill card');
  });
});
