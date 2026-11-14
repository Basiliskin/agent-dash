'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { checkpointChoice, type CheckpointChoice } from '../lib/card-detail';
import { serverApi } from './server-api';
import { useServerAction } from './use-server-action';

type Act = (action: () => Promise<unknown>, done?: () => void) => void;

/**
 * At a checkpoint: where to try the work, and the note that passes the checkpoint or stops the card there. Nothing
 * when the card does not wait at one.
 */
export function CheckpointDecision(props: { readonly card: CardDetailView; readonly act?: Act }): ReactElement | null {
  const { card } = props;
  const own = useServerAction();
  const act: Act =
    props.act ??
    ((action, done) => {
      own.act(() => action().then(done));
    });
  const [note, setNote] = useState('');
  const choice = checkpointChoice(card);
  if (choice === undefined) return null;
  const empty = note.trim() === '';
  const decide = (stop: boolean) => () => {
    act(
      () => (stop ? serverApi.stopAtCheckpoint(card.id, note) : serverApi.approve(card.id, note)),
      () => {
        setNote('');
      },
    );
  };
  return (
    <section className="checkpoint" aria-label="Checkpoint">
      <TryIt choice={choice} />
      <textarea
        aria-label="Note"
        rows={3}
        placeholder="What did you decide? The next task reads this (needed to pass or stop)"
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="row">
        <Decide label={choice.passLabel} primary disabled={empty} onClick={decide(false)} />
        <Decide label="Stop here" disabled={empty} onClick={decide(true)} />
      </div>
      {own.error !== undefined && <p className="error">{own.error}</p>}
    </section>
  );
}

/** Where the checkpoint's work is, a command to go there, and what passing the checkpoint starts. */
function TryIt({ choice }: { readonly choice: CheckpointChoice }): ReactElement {
  return (
    <>
      {choice.runs ? (
        <p>
          Try it: <code>{choice.command}</code> <CopyCommand command={choice.command} />
        </p>
      ) : (
        <p>
          Try the work in <code>{choice.path}</code> <CopyCommand command={choice.command} />. The handoff note says how
          to run it.
        </p>
      )}
      <p className="dim">{choice.next}</p>
    </>
  );
}

interface DecideProps {
  readonly label: string;
  readonly primary?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

function Decide(props: DecideProps): ReactElement {
  return (
    <button
      type="button"
      className={props.primary === true ? 'primary' : undefined}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

function CopyCommand({ command }: { readonly command: string }): ReactElement {
  return (
    <button
      type="button"
      className="link"
      onClick={() => {
        void navigator.clipboard.writeText(command);
      }}
    >
      Copy command
    </button>
  );
}
