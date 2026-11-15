'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { removePlaceholder } from '../lib/attachments';
import { costRoom, questionRound } from '../lib/card-detail';
import { AttachableTextarea, AttachmentTray, useAttachmentDraft, type AttachmentDraft } from './attachments';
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
  const draft = useAttachmentDraft(card.attachments);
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
      <AnswerBoxes questions={round.questions} answers={answers} setAnswers={setAnswers} draft={draft} busy={busy} />
      <AttachmentTray
        draft={draft}
        disabled={busy}
        onRemoved={(attachment) => {
          setAnswers((now) => now.map((a) => removePlaceholder(a, attachment)));
        }}
      />
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={blocked}
          onClick={() => {
            act(async () => serverApi.answer(card.id, answers, await draft.body()), { toast: 'Answers sent' });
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

interface AnswerBoxesProps {
  readonly questions: readonly { readonly text: string }[];
  readonly answers: readonly string[];
  readonly setAnswers: (change: (answers: readonly string[]) => readonly string[]) => void;
  readonly draft: AttachmentDraft;
  readonly busy: boolean;
}

/** Each question with its answer box; files pasted or dropped into any box go with the answers. */
function AnswerBoxes({ questions, answers, setAnswers, draft, busy }: AnswerBoxesProps): ReactElement {
  return (
    <ol>
      {questions.map((q, i) => (
        <li key={q.text}>
          <p className="pre">{q.text}</p>
          <AttachableTextarea
            aria-label={`Answer ${String(i + 1)}`}
            rows={2}
            value={answers[i] ?? ''}
            disabled={busy}
            draft={draft}
            onChange={(value) => {
              setAnswers((now) => now.map((a, j) => (j === i ? value : a)));
            }}
          />
        </li>
      ))}
    </ol>
  );
}
