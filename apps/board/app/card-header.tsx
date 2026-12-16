'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { canMerge, cardTone, money, reviewLabel } from '../lib/board';
import { canDiscard, columnText } from '../lib/discard';
import { controlActions, costRoom, lessonLabel, reviewActions } from '../lib/card-detail';
import { canEdit } from '../lib/edit-card';
import { originText } from '../lib/card-page';
import { preventionOrigin } from '../lib/prevention';
import { ActButton } from './act-button';
import { AutoNote, AutoSwitch } from './auto-controls';
import { useShell } from './shell-data';
import { ApproveButton } from './approve-button';
import { DeleteButton, DiscardButton } from './board-tile';
import { PullRequestActions } from './pull-request-actions';
import { CostLimit } from './cost-limit';
import { EditCard } from './edit-card';
import { useAttachmentDraft } from './attachments';
import { ReviewComment } from './review-comment';
import { FixButton } from './fix-button';
import { serverApi } from './server-api';
import { useReplySending } from './suggested-replies';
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
          <span className="chip">{columnText(card)}</span>
          {card.review && <span className={`chip tone-${tone ?? 'quiet'}`}>{reviewLabel(card.review)}</span>}
          <Origin card={card} />
          {card.costUsd > 0 && <span>{money(card.costUsd)}</span>}
        </p>
        <CardAuto id={card.id} />
      </div>
      <ColumnAction card={card} />
      <ControlButtons card={card} />
      <ReviewButtons card={card} />
    </header>
  );
}

/** The card's Auto switch and what Auto does at its stop, from the board's shared cards. */
function CardAuto({ id }: { id: string }): ReactElement | null {
  const shell = useShell();
  const server = useServerAction(shell.refresh);
  const tile = shell.cards?.find((c) => c.id === id);
  if (!tile) return null;
  return (
    <>
      <AutoSwitch card={tile} server={server} />
      <AutoNote card={tile} server={server} />
      {server.error && <p className="error">{server.error}</p>}
    </>
  );
}

/**
 * The card's own actions: Edit, which changes a queued card's title and goal before it starts, and the tasks not
 * started yet of any card not Done;
 * Move to Ready, which starts the card once a slot is free and plan usage allows, and Delete, which removes a
 * Backlog card for good and goes back to the Board; and Merge PR, which lands the pull request an approved card
 * opened. None while a one-click reply to the card is being sent.
 */
function ColumnAction({ card }: { card: CardDetailView }): ReactElement | null {
  const server = useServerAction();
  const router = useRouter();
  const sending = useReplySending(card.id);
  if (sending || (card.column !== 'backlog' && card.column !== 'ready' && !canMerge(card) && !canEdit(card))) {
    return null;
  }
  return (
    <div className="card-actions">
      <EditCard key={card.id} card={card} server={server} formClassName="send-back" />
      {card.column === 'done' && <PullRequestActions key={card.id} card={card} server={server} />}
      {card.column === 'backlog' && (
        <>
          <DeleteButton
            card={card}
            server={server}
            done={() => {
              router.push('/');
            }}
          />
          <ActButton
            server={server}
            id="ready"
            label="Move to Ready"
            busyLabel="Moving…"
            toast="Moved to Ready"
            className="primary"
            call={() => serverApi.moveToReady(card.id)}
          />
        </>
      )}
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}

/** Where the card came from: its issue, the schedule or webhook that made it, or the failed card it prevents. */
function Origin({ card }: { card: CardDetailView }): ReactElement | null {
  const text = originText(card);
  if (text === undefined) return null;
  if (card.issue) return <a href={card.issue.url}>{text}</a>;
  if (card.schedule !== undefined) return <Link href="/schedules">{text}</Link>;
  const prevention = preventionOrigin(card);
  if (prevention && 'href' in prevention) return <Link href={prevention.href}>{text}</Link>;
  return <span>{text}</span>;
}

/** Pause, resume or kill the card's task while it runs. Pausing frees its slot; killing sends the card to review. */
/** Pause, Resume and Kill for the card's running or paused task, with a note while it waits to resume. */
export function ControlButtons({ card }: { card: CardDetailView }): ReactElement | null {
  const server = useServerAction();
  const { canPause, canResume, canKill, note } = controlActions(card);
  if (!canKill) return null;
  return (
    <div className="card-actions">
      {note && <span className="dim">{note}</span>}
      {canPause && (
        <ActButton
          server={server}
          id="pause"
          label="Pause"
          busyLabel="Pausing…"
          toast="Paused"
          call={() => serverApi.pause(card.id)}
        />
      )}
      {canResume && (
        <ActButton
          server={server}
          id="resume"
          label="Resume"
          busyLabel="Resuming…"
          toast="Resume asked for"
          call={() => serverApi.resume(card.id)}
        />
      )}
      <ActButton
        server={server}
        id="kill"
        label="Kill"
        busyLabel="Killing…"
        toast="Killed"
        className="danger"
        call={() => serverApi.kill(card.id)}
      />
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}

/**
 * Send back and Approve, for a card in Needs review. Sending back opens a box for the comment it needs. None while a
 * one-click reply to the card is being sent, as on the Board.
 */
function ReviewButtons({ card }: { card: CardDetailView }): ReactElement | null {
  const [sendingBack, setSendingBack] = useState(false);
  const server = useServerAction();
  const { canReject } = reviewActions(card, useReplySending(card.id));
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
      <ApproveButton card={card} server={server} />
      {canDiscard(card) && <DiscardButton card={card} server={server} />}
      {server.error && <p className="error">{server.error}</p>}
      {(sendingBack || costRoom(card).over) && <CostLimit key={card.costLimitUsd} card={card} server={server} />}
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
  const draft = useAttachmentDraft(card.attachments);
  const server = useServerAction(onClose);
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
        draft={draft}
        sendBackDraft={card.review?.sendBackDraft}
      />
      <div className="send-back-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActButton
          server={server}
          id="reject"
          label="Send back"
          busyLabel="Sending back…"
          toast={`Sent back to ${card.rejectsTo ?? 'the agent'}`}
          className="primary"
          disabled={costRoom(card).over || comment.trim() === ''}
          call={async () => serverApi.reject(card.id, comment, lesson, await draft.body())}
        />
      </div>
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}
