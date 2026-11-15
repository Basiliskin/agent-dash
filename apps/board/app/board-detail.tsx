'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, CardTileView } from '@agent-board/events';
import { ago, cardTone, money, reviewLabel, taskNote } from '../lib/board';
import { columnLabel } from '../lib/board-columns';
import { controlActions, costRoom, lessonLabel, reviewActions } from '../lib/card-detail';
import { CheckpointDecision } from './checkpoint-decision';
import { CostLimit } from './cost-limit';
import { FixButton } from './fix-button';
import { ReviewComment } from './review-comment';
import { serverApi } from './server-api';

type Act = (action: () => Promise<unknown>, done?: () => void) => void;

interface DetailProps {
  readonly tile: CardTileView;
  readonly now: Date;
  readonly act: Act;
}

/** The selected card beside the list: its goal, why it waits, its chain with what each task did, and its actions. */
export function BoardDetail({ tile, now, act }: DetailProps): ReactElement {
  const card = useCardDetail(tile);
  const tone = cardTone(tile);
  return (
    <aside className="detail" aria-label="Selected card">
      <div className="detail-top">
        <span className={`chip${tone ? ` tone-${tone}` : ''}`}>{columnLabel(tile.column)}</span>
        <Link href={`/cards/${tile.id}`}>Open card ↗</Link>
      </div>
      <h2>{tile.title}</h2>
      {card && <p className="detail-goal">{card.goal}</p>}
      {tile.review && (
        <div className={`detail-review tone-${tone ?? 'quiet'}`}>
          <strong>{reviewLabel(tile.review)}</strong> {tile.review.summary}
        </div>
      )}
      {card && <Chain card={card} />}
      <p className="detail-facts">
        {money(tile.costUsd)} spent · updated {ago(tile.updatedAt, now)}
        {tile.pullRequestUrl !== undefined && (
          <>
            {' · '}
            <a href={tile.pullRequestUrl}>Pull request</a>
          </>
        )}
      </p>
      {card && <DetailActions key={card.id} card={card} act={act} />}
    </aside>
  );
}

/** The card's full view, loaded when the selection changes and again whenever its tile says it changed. */
function useCardDetail(tile: CardTileView): CardDetailView | undefined {
  const [card, setCard] = useState<CardDetailView>();
  useEffect(() => {
    let current = true;
    serverApi.card(tile.id).then(
      (loaded) => {
        if (current) setCard(loaded);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [tile.id, tile.updatedAt]);
  return card?.id === tile.id ? card : undefined;
}

function Chain({ card }: { readonly card: CardDetailView }): ReactElement {
  return (
    <ol className="detail-chain">
      {card.tasks.map((task) => (
        <li key={task.id} className={`step ${task.status}`}>
          <span className="step-agent">{task.agent}</span> <span className="dim">{task.title}</span>{' '}
          <span className="dim">· {task.status}</span>
          {taskNote(task) !== undefined && <div className="step-note">{taskNote(task)}</div>}
        </li>
      ))}
    </ol>
  );
}

function DetailActions({ card, act }: { readonly card: CardDetailView; readonly act: Act }): ReactElement | null {
  if (card.column === 'needs_review') return <ReviewActions card={card} act={act} />;
  if (card.column === 'backlog') {
    return (
      <div className="detail-actions">
        <button
          type="button"
          className="primary"
          onClick={() => {
            act(() => serverApi.moveToReady(card.id));
          }}
        >
          Move to Ready
        </button>
      </div>
    );
  }
  return <ControlActions card={card} act={act} />;
}

/** Approve, or send the card back with a comment, and a lesson if the user asks for one. */
function ReviewActions({ card, act }: { readonly card: CardDetailView; readonly act: Act }): ReactElement {
  const [comment, setComment] = useState('');
  const [lesson, setLesson] = useState(false);
  const { canApprove, approveLabel } = reviewActions(card);
  const target = card.rejectsTo ?? 'the agent';
  const { over } = costRoom(card);
  return (
    <div className="detail-actions">
      <CheckpointDecision card={card} />
      <CostLimit key={card.costLimitUsd} card={card} act={act} />
      <ReviewComment
        placeholder={`Comment for ${target} (needed to send it back)`}
        comment={comment}
        onComment={setComment}
        lessonLabel={lessonLabel(card)}
        lesson={lesson}
        onLesson={setLesson}
      />
      <div className="row">
        <FixButton card={card} />
        {canApprove && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              act(() => serverApi.approve(card.id));
            }}
          >
            {approveLabel}
          </button>
        )}
        <button
          type="button"
          disabled={over || comment.trim() === ''}
          onClick={() => {
            act(
              () => serverApi.reject(card.id, comment, lesson),
              () => {
                setComment('');
                setLesson(false);
              },
            );
          }}
        >
          Send back to {target}
        </button>
      </div>
    </div>
  );
}

/** Pause, resume or kill the card's running task. */
function ControlActions({ card, act }: { readonly card: CardDetailView; readonly act: Act }): ReactElement | null {
  const { canPause, canResume, canKill, note } = controlActions(card);
  if (!canKill) return null;
  return (
    <div className="detail-actions row">
      {canPause && (
        <button
          type="button"
          onClick={() => {
            act(() => serverApi.pause(card.id));
          }}
        >
          Pause
        </button>
      )}
      {canResume && (
        <button
          type="button"
          onClick={() => {
            act(() => serverApi.resume(card.id));
          }}
        >
          Resume
        </button>
      )}
      <button
        type="button"
        className="danger"
        onClick={() => {
          act(() => serverApi.kill(card.id));
        }}
      >
        Kill
      </button>
      {note !== undefined && <span className="dim">{note}</span>}
    </div>
  );
}
