'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { cardTone, money, reviewLabel } from '../lib/board';
import { columnLabel } from '../lib/board-columns';
import { controlActions, costRoom, lessonLabel, reviewActions } from '../lib/card-detail';
import { originText } from '../lib/card-page';
import { CostLimit } from './cost-limit';
import { ReviewComment } from './review-comment';
import { FixButton } from './fix-button';
import { serverApi } from './server-api';
import { useServerAction } from './use-server-action';

/** The card's title and facts, with every action the card allows right now on the right. */
export function CardHeader({ card }: { card: CardDetailView }): ReactElement {
  const tone = cardTone(card);
  return (
    <header className="card-head">
      <Link href="/" className="card-back" aria-label="Back to the Board">
        ←
      </Link>
      <div className="card-head-title">
        <h1>{card.title}</h1>
        <p className="card-head-meta">
          <span className="chip">{columnLabel(card.column)}</span>
          {card.review && <span className={`chip tone-${tone ?? 'quiet'}`}>{reviewLabel(card.review)}</span>}
          <Origin card={card} />
          {card.costUsd > 0 && <span>{money(card.costUsd)}</span>}
        </p>
      </div>
      <ReadyButton card={card} />
      <ControlButtons card={card} />
      <ReviewButtons card={card} />
    </header>
  );
}

/** Move to Ready, for a card in Backlog: it starts once a slot is free and plan usage allows. */
function ReadyButton({ card }: { card: CardDetailView }): ReactElement | null {
  const { busy, error, act } = useServerAction();
  if (card.column !== 'backlog') return null;
  return (
    <div className="card-actions">
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => {
          act(() => serverApi.moveToReady(card.id));
        }}
      >
        Move to Ready
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Where the card came from: its issue, the schedule that made it, or the webhook that called it in. */
function Origin({ card }: { card: CardDetailView }): ReactElement | null {
  const text = originText(card);
  if (text === undefined) return null;
  if (card.issue) return <a href={card.issue.url}>{text}</a>;
  if (card.schedule !== undefined) return <Link href="/schedules">{text}</Link>;
  return <span>{text}</span>;
}

/** Pause, resume or kill the card's task while it runs. Pausing frees its slot; killing sends the card to review. */
/** Pause, Resume and Kill for the card's running or paused task, with a note while it waits to resume. */
export function ControlButtons({ card }: { card: CardDetailView }): ReactElement | null {
  const { busy, error, act } = useServerAction();
  const { canPause, canResume, canKill, note } = controlActions(card);
  if (!canKill) return null;
  const button = (label: string, call: () => Promise<unknown>, className?: string) => (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        act(call);
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="card-actions">
      {note && <span className="dim">{note}</span>}
      {canPause && button('Pause', () => serverApi.pause(card.id))}
      {canResume && button('Resume', () => serverApi.resume(card.id))}
      {button('Kill', () => serverApi.kill(card.id), 'danger')}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Send back and Approve, for a card in Needs review. Sending back opens a box for the comment it needs. */
function ReviewButtons({ card }: { card: CardDetailView }): ReactElement | null {
  const [sendingBack, setSendingBack] = useState(false);
  const { busy, error, act } = useServerAction();
  const { canApprove, canReject, approveLabel } = reviewActions(card);
  if (!canReject) return null;
  return (
    <div className="card-actions">
      <FixButton card={card} />
      <button
        type="button"
        aria-expanded={sendingBack}
        onClick={() => {
          setSendingBack(!sendingBack);
        }}
      >
        Send back…
      </button>
      {canApprove && (
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            act(() => serverApi.approve(card.id));
          }}
        >
          {approveLabel}
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {(sendingBack || costRoom(card).over) && <CostLimit key={card.costLimitUsd} card={card} act={act} />}
      {sendingBack && (
        <SendBack
          card={card}
          onClose={() => {
            setSendingBack(false);
          }}
        />
      )}
    </div>
  );
}

/** The comment that sends the card back to an agent, and the box that also asks that agent for a lesson. */
function SendBack({ card, onClose }: { card: CardDetailView; onClose: () => void }): ReactElement {
  const [comment, setComment] = useState('');
  const [lesson, setLesson] = useState(false);
  const { busy, error, act } = useServerAction(onClose);
  return (
    <div className="send-back" role="dialog" aria-label="Send back">
      <p>Goes back to {card.rejectsTo ?? 'the agent'}, who continues its session with your comment.</p>
      <ReviewComment
        placeholder="What should the agent change?"
        comment={comment}
        onComment={setComment}
        lessonLabel={lessonLabel(card)}
        lesson={lesson}
        onLesson={setLesson}
      />
      <div className="send-back-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || costRoom(card).over || comment.trim() === ''}
          onClick={() => {
            act(() => serverApi.reject(card.id, comment, lesson));
          }}
        >
          Send back
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
