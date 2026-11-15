'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { costRoom, questionRound } from '../lib/card-detail';
import { serverApi } from './server-api';
import { useServerAction } from './use-server-action';

/**
 * The questions the card's agent asked, each with a box that starts on the answer it recommends, and one button
 * that sends them all; its session goes on with them. Nothing unless the card waits on answers.
 */
export function QuestionRound({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const round = questionRound(card);
  // Keyed by the task's questions, so a new round starts from its own recommended answers.
  return round ? <Round key={round.questions.map((q) => q.text).join('\n')} card={card} /> : null;
}

function Round({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const round = questionRound(card);
  const [answers, setAnswers] = useState<readonly string[]>(round?.answers ?? []);
  const { busy, error, act } = useServerAction();
  if (!round) return null;
  const { over } = costRoom(card);
  const blocked = busy || over || answers.some((a) => a.trim() === '');
  return (
    <section className="questions" aria-label="Questions" aria-busy={busy}>
      <p>
        <strong>{round.agent}</strong> asks before going on. Each box holds its recommended answer; change any you
        disagree with.
      </p>
      <ol>
        {round.questions.map((q, i) => (
          <li key={q.text}>
            <p className="pre">{q.text}</p>
            <textarea
              aria-label={`Answer ${String(i + 1)}`}
              rows={2}
              value={answers[i] ?? ''}
              disabled={busy}
              onChange={(e) => {
                setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)));
              }}
            />
          </li>
        ))}
      </ol>
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={blocked}
          onClick={() => {
            act(() => serverApi.answer(card.id, answers));
          }}
        >
          {busy ? 'Sending…' : 'Send answers'}
        </button>
        {over && <span className="dim">{costRoom(card).text}</span>}
      </div>
      {error !== undefined && <p className="error">{error}</p>}
    </section>
  );
}
