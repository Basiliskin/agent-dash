'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, CardTileView } from '@agent-board/events';
import { ago, cardTone, money, reviewLabel, taskNote } from '../lib/board';
import { goalAttachments } from '../lib/attachments';
import { canDiscard, columnText } from '../lib/discard';
import { controlActions, costRoom, lessonLabel, questionRound } from '../lib/card-detail';
import { ActButton } from './act-button';
import { AutoNote, AutoSwitch } from './auto-controls';
import { ApproveButton } from './approve-button';
import { PullRequestActions } from './pull-request-actions';
import { CheckpointDecision, TryOut } from './checkpoint-decision';
import { CostLimit } from './cost-limit';
import { EditCard } from './edit-card';
import { DiscardButton } from './board-tile';
import { FixButton } from './fix-button';
import { QuestionRound } from './question-round';
import { AttachmentList, useAttachmentDraft } from './attachments';
import { ReviewComment } from './review-comment';
import { serverApi } from './server-api';
import { SuggestedReplies, useReplySending } from './suggested-replies';
import type { ServerAction } from './use-server-action';

interface DetailProps {
  readonly tile: CardTileView;
  readonly now: Date;
  /** Runs the panel's buttons, shared with the page, so one call runs at a time and says it is working. */
  readonly server: ServerAction;
  /** On a phone, where the panel is a full-screen sheet over the list: closes it, back to the list. */
  readonly onBack?: (() => void) | undefined;
}

/**
 * The selected card beside the list, or over it as a full-screen sheet on a phone: its goal, why it waits, its chain
 * with what each task did, and its actions.
 */
export function BoardDetail({ tile, now, server, onBack }: DetailProps): ReactElement {
  const card = useCardDetail(tile);
  const tone = cardTone(tile);
  return (
    <aside className={`detail${onBack ? ' sheet' : ''}`} aria-label="Selected card">
      <DetailTop tile={tile} onBack={onBack} />
      <h2>{tile.title}</h2>
      {card && <p className="detail-goal">{card.goal}</p>}
      {card && <AttachmentList cardId={card.id} attachments={goalAttachments(card.attachments)} />}
      {tile.review && (
        <div className={`detail-review tone-${tone ?? 'quiet'}`}>
          <strong>{reviewLabel(tile.review)}</strong> {tile.review.summary}
        </div>
      )}
      <AutoNote card={tile} server={server} />
      <AutoSwitch card={tile} server={server} />
      {card && <Chain card={card} />}
      <p className="detail-facts">
        {money(tile.costUsd)} spent · updated {ago(tile.updatedAt, now)}
        {tile.pullRequestUrl !== undefined && (
          <>
            {' · '}
            <a href={tile.pullRequestUrl} target="_blank" rel="noreferrer">
              Pull request
            </a>
          </>
        )}
      </p>
      <SuggestedReplies card={tile} />
      {card && <DetailActions key={card.id} card={card} server={server} />}
    </aside>
  );
}

/** The card's column and a link to its page, with the sheet's back button on a phone. */
function DetailTop({ tile, onBack }: { readonly tile: CardTileView; readonly onBack?: (() => void) | undefined }) {
  const tone = cardTone(tile);
  return (
    <div className="detail-top">
      {onBack && (
        <button type="button" className="detail-back" onClick={onBack}>
          ← Board
        </button>
      )}
      <span className={`chip${tone ? ` tone-${tone}` : ''}`}>{columnText(tile)}</span>
      <Link href={`/cards/${tile.id}`}>Open card ↗</Link>
    </div>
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

/** The card's buttons for its column; none while a one-click reply to it is being sent. */
function DetailActions({
  card,
  server,
}: {
  readonly card: CardDetailView;
  readonly server: ServerAction;
}): ReactElement | null {
  const sending = useReplySending(card.id);
  if (sending) return null;
  if (questionRound(card)) {
    return (
      <>
        <div className="detail-actions">
          <QuestionRound card={card} />
        </div>
        <ControlActions card={card} server={server} />
      </>
    );
  }
  if (card.column === 'needs_review') return <ReviewActions card={card} server={server} />;
  if (card.column === 'done') {
    return (
      <div className="detail-actions">
        <PullRequestActions key={card.id} card={card} server={server} />
      </div>
    );
  }
  if (card.column === 'backlog' || card.column === 'ready') return <QueuedActions card={card} server={server} />;
  return <ControlActions card={card} server={server} />;
}

/** Edit for a queued card, and Move to Ready in Backlog. */
function QueuedActions({
  card,
  server,
}: {
  readonly card: CardDetailView;
  readonly server: ServerAction;
}): ReactElement {
  return (
    <div className="detail-actions">
      <EditCard card={card} server={server} formClassName="detail-edit" />
      {card.column === 'backlog' && (
        <ActButton
          server={server}
          id={`ready:${card.id}`}
          label="Move to Ready"
          busyLabel="Moving…"
          toast="Moved to Ready"
          className="primary"
          call={() => serverApi.moveToReady(card.id)}
        />
      )}
    </div>
  );
}

/** Approve, or send the card back with a comment, and a lesson if the user asks for one. */
function ReviewActions({
  card,
  server,
}: {
  readonly card: CardDetailView;
  readonly server: ServerAction;
}): ReactElement {
  const [comment, setComment] = useState('');
  const [lesson, setLesson] = useState(false);
  const draft = useAttachmentDraft(card.attachments);
  const target = card.rejectsTo ?? 'the agent';
  const { over } = costRoom(card);
  return (
    <div className="detail-actions">
      <EditCard card={card} server={server} formClassName="detail-edit" />
      <CheckpointDecision card={card} />
      <TryOut card={card} />
      <CostLimit key={card.costLimitUsd} card={card} server={server} />
      <ReviewComment
        placeholder={`Comment for ${target} (needed to send it back)`}
        comment={comment}
        onComment={setComment}
        lessonLabel={lessonLabel(card)}
        lesson={lesson}
        onLesson={setLesson}
        draft={draft}
        sendBackDraft={card.review?.sendBackDraft}
      />
      <div className="row">
        <FixButton card={card} />
        <ApproveButton card={card} server={server} />
        {canDiscard(card) && <DiscardButton card={card} server={server} />}
        <ActButton
          server={server}
          id={`reject:${card.id}`}
          label={`Send back to ${target}`}
          busyLabel="Sending back…"
          toast={`Sent back to ${target}`}
          disabled={over || comment.trim() === ''}
          call={async () => serverApi.reject(card.id, comment, lesson, await draft.body())}
          done={() => {
            setComment('');
            setLesson(false);
            draft.clear();
          }}
        />
      </div>
    </div>
  );
}

/** Pause, resume or kill the card's running task. */
function ControlActions({
  card,
  server,
}: {
  readonly card: CardDetailView;
  readonly server: ServerAction;
}): ReactElement | null {
  const { canPause, canResume, canKill, note } = controlActions(card);
  if (!canKill) return <EditCard card={card} server={server} formClassName="detail-edit" />;
  return (
    <div className="detail-actions row">
      <EditCard card={card} server={server} formClassName="detail-edit" />
      {canPause && (
        <ActButton
          server={server}
          id={`pause:${card.id}`}
          label="Pause"
          busyLabel="Pausing…"
          toast="Paused"
          call={() => serverApi.pause(card.id)}
        />
      )}
      {canResume && (
        <ActButton
          server={server}
          id={`resume:${card.id}`}
          label="Resume"
          busyLabel="Resuming…"
          toast="Resume asked for"
          call={() => serverApi.resume(card.id)}
        />
      )}
      <ActButton
        server={server}
        id={`kill:${card.id}`}
        label="Kill"
        busyLabel="Killing…"
        toast="Killed"
        className="danger"
        call={() => serverApi.kill(card.id)}
      />
      {note !== undefined && <span className="dim">{note}</span>}
    </div>
  );
}
