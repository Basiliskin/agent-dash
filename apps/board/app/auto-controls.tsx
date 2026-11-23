'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { CardTileView } from '@agent-board/events';
import { autoMergeSwitchText, autoNote, autoSwitchText, showsAutoMergeSwitch } from '../lib/auto';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import type { ServerAction } from './use-server-action';
import './auto.css';

type AutoCard = Pick<CardTileView, 'id' | 'auto'>;

/** Words before each kind of note Auto leaves on a card. */
const NOTE_LEAD = {
  waiting: 'Auto: ',
  held: 'Needs you: ',
  merge: 'Auto merge waits: ',
  merge_stopped: 'Auto merge turned off: ',
} as const;

/**
 * The time now, ticking every second while `running`, for a countdown. It is read afresh the moment the countdown
 * starts, so a reply that appears long after the component mounted does not show a stale, longer wait.
 */
function useSecondTick(running: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!running) return;
    setNow(new Date());
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [running]);
  return now;
}

/**
 * What Auto does at the card's stop: the reply it is about to send, with a countdown, Undo and Send now; what it waits
 * for; or why it left the stop to the user. Nothing when Auto has nothing to say.
 */
export function AutoNote({
  card,
  server,
}: {
  readonly card: AutoCard;
  readonly server: ServerAction;
}): ReactElement | null {
  const now = useSecondTick(card.auto?.pending !== undefined);
  const note = autoNote(card.auto, now);
  if (!note) return null;
  if (note.kind !== 'pending') {
    return (
      <p className={`auto-note ${note.kind}`}>
        {NOTE_LEAD[note.kind]}
        {note.text}
      </p>
    );
  }
  return (
    <div className="auto-note pending">
      <span>
        Auto: <b>{note.text}</b> in {String(note.seconds)}s
      </span>
      <ActButton
        server={server}
        id={`auto-undo:${card.id}`}
        label="Undo"
        busyLabel="Stopping…"
        toast="Auto’s reply stopped: this one is yours"
        call={() => serverApi.undoAuto(card.id)}
      />
      <ActButton
        server={server}
        id={`auto-send:${card.id}`}
        label="Send now"
        busyLabel="Sending…"
        toast="Auto’s reply sent"
        call={() => serverApi.sendAutoNow(card.id)}
      />
    </div>
  );
}

/**
 * The card's own Auto switch, and Follow Settings once it has one; on repo work, its Auto merge switch too. General
 * work opens no pull request, so it has no Auto merge.
 */
export function AutoSwitch({
  card,
  server,
}: {
  readonly card: AutoCard & Pick<CardTileView, 'work' | 'pullRequestMerged'>;
  readonly server: ServerAction;
}): ReactElement | null {
  const { auto } = card;
  if (!auto) return null;
  return (
    <div className="auto-switch">
      <ActButton
        server={server}
        id={`auto-set:${card.id}`}
        label={autoSwitchText(auto)}
        busyLabel="Saving…"
        className={auto.on ? 'auto-toggle on' : 'auto-toggle'}
        toast={auto.on ? 'Auto off for this card' : 'Auto on for this card'}
        call={() => serverApi.setCardAuto(card.id, !auto.on)}
      />
      {auto.own !== undefined && (
        <ActButton
          server={server}
          id={`auto-follow:${card.id}`}
          label="Follow Settings"
          busyLabel="Saving…"
          toast="Auto follows Settings"
          call={() => serverApi.setCardAuto(card.id, null)}
        />
      )}
      {showsAutoMergeSwitch(card) && (
        <ActButton
          server={server}
          id={`auto-merge:${card.id}`}
          label={autoMergeSwitchText(auto)}
          busyLabel="Saving…"
          className={auto.autoMerge === true ? 'auto-toggle on' : 'auto-toggle'}
          toast={auto.autoMerge === true ? 'Auto merge off for this card' : 'Auto merge on for this card'}
          call={() => serverApi.setCardAutoMerge(card.id, auto.autoMerge !== true)}
        />
      )}
    </div>
  );
}
