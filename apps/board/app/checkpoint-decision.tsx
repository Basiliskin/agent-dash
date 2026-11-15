'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { checkpointChoice, type CheckpointChoice } from '../lib/card-detail';
import { serverApi } from './server-api';
import { useCopy } from './toast';
import { useServerAction } from './use-server-action';

/**
 * At a checkpoint: where to try the work, and the note that passes the checkpoint or stops the card there. Nothing
 * when the card does not wait at one. Deciding pushes the work's branch first, which can take a while, so the box
 * says so and takes no second click until the server answers.
 */
export function CheckpointDecision({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const [note, setNote] = useState('');
  const [stopping, setStopping] = useState(false);
  const { busy, error, act } = useServerAction(() => {
    setNote('');
  });
  const choice = checkpointChoice(card);
  if (choice === undefined) return null;
  const blocked = busy || note.trim() === '';
  const decide = (stop: boolean) => () => {
    setStopping(stop);
    act(() => (stop ? serverApi.stopAtCheckpoint(card.id, note) : serverApi.approve(card.id, note)), {
      toast: stop ? 'Stopped at the checkpoint' : 'Checkpoint passed',
    });
  };
  return (
    <section className="checkpoint" aria-label="Checkpoint" aria-busy={busy}>
      <TryIt choice={choice} />
      <textarea
        aria-label="Note"
        rows={3}
        placeholder="What did you decide? The next task reads this (needed to pass or stop)"
        value={note}
        disabled={busy}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="row">
        <Decide
          label={busy && !stopping ? 'Passing…' : choice.passLabel}
          primary
          disabled={blocked}
          onClick={decide(false)}
        />
        <Decide label={busy && stopping ? 'Stopping…' : 'Stop here'} disabled={blocked} onClick={decide(true)} />
      </div>
      {busy && <p className="dim">Keeping this work&apos;s branch on GitHub first; this can take a few seconds.</p>}
      {error !== undefined && <p className="error">{error}</p>}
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
  const copy = useCopy();
  return (
    <button
      type="button"
      className="link"
      onClick={() => {
        copy(command, 'Command');
      }}
    >
      Copy command
    </button>
  );
}
