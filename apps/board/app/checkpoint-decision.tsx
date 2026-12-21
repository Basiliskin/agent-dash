'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { removePlaceholder } from '../lib/attachments';
import { OpenPrototype } from './open-prototype';
import { checkpointChoice, tryOut, type CheckpointChoice, type TryWork } from '../lib/card-detail';
import {
  AttachableTextarea,
  AttachmentPills,
  PickButton,
  useAttachmentDraft,
  type AttachmentDraft,
} from './attachments';
import { serverApi } from './server-api';
import { useCopy } from './toast';
import { useServerAction } from './use-server-action';

/**
 * At a checkpoint: where to try the work, and the note that passes the checkpoint or stops the card there, with any
 * files pasted, dropped or picked for it; every later task reads them with the note. Nothing when the card does not
 * wait at one. Deciding pushes the work's branch first, which can take a while, so the box
 * says so and takes no second click until the server answers.
 */
export function CheckpointDecision({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const [note, setNote] = useState('');
  const [stopping, setStopping] = useState(false);
  const draft = useAttachmentDraft(card.attachments);
  const { busy, error, act } = useServerAction(() => {
    setNote('');
    draft.clear();
  });
  const choice = checkpointChoice(card);
  if (choice === undefined) return null;
  const blocked = busy || note.trim() === '';
  const decide = (stop: boolean) => () => {
    setStopping(stop);
    act(
      async () => {
        const files = await draft.body();
        return stop ? serverApi.stopAtCheckpoint(card.id, note, files) : serverApi.approve(card.id, note, files);
      },
      { toast: stop ? 'Stopped at the checkpoint' : 'Checkpoint passed' },
    );
  };
  return (
    <section className="checkpoint" aria-label="Checkpoint" aria-busy={busy}>
      <TryIt choice={choice} />
      <NoteBox note={note} setNote={setNote} draft={draft} busy={busy} />
      <div className="row">
        <Decide
          label={busy && !stopping ? 'Passing…' : choice.passLabel}
          primary
          disabled={blocked}
          onClick={decide(false)}
        />
        <Decide label={busy && stopping ? 'Stopping…' : 'Stop here'} disabled={blocked} onClick={decide(true)} />
        <span className="attach-end">
          <PickButton draft={draft} disabled={busy} />
        </span>
      </div>
      {busy && <p className="dim">Keeping this work&apos;s branch on GitHub first; this can take a few seconds.</p>}
      {error !== undefined && <p className="error">{error}</p>}
    </section>
  );
}

interface NoteBoxProps {
  readonly note: string;
  readonly setNote: (change: (note: string) => string) => void;
  readonly draft: AttachmentDraft;
  readonly busy: boolean;
}

/** The note, which takes pasted and dropped files, and the files waiting to go with it as slim pills. */
function NoteBox({ note, setNote, draft, busy }: NoteBoxProps): ReactElement {
  return (
    <>
      <AttachableTextarea
        aria-label="Note"
        rows={3}
        placeholder="What did you decide? The next task reads this (needed to pass or stop)"
        value={note}
        disabled={busy}
        onChange={(text) => {
          setNote(() => text);
        }}
        draft={draft}
      />
      <AttachmentPills
        draft={draft}
        onRemoved={(attachment) => {
          setNote((now) => removePlaceholder(now, attachment));
        }}
      />
    </>
  );
}

/**
 * A finished checkpoint's work the card does not wait at, because its plan edits cancel what was to run after it:
 * where to try it before approving. Nothing otherwise. Approve and Send back stay as they are.
 */
export function TryOut({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const work = tryOut(card);
  if (work === undefined) return null;
  return (
    <section className="checkpoint" aria-label="Try it">
      <WorkCommand work={work} />
      <p className="dim">
        The plan edits cancel what was to run after this. Approving opens the pull request without it.
      </p>
    </section>
  );
}

/** Where the checkpoint's work is, a command to go there, and what passing the checkpoint starts. */
function TryIt({ choice }: { readonly choice: CheckpointChoice }): ReactElement {
  return (
    <>
      <WorkCommand work={choice} />
      <p className="dim">{choice.next}</p>
    </>
  );
}

/**
 * The command that tries the work, or where the work is when the task did not say how to run it. An agent that
 * changes no files has nothing to run or open, so it gets no command to copy: the user picks one of its options.
 */
function WorkCommand({ work }: { readonly work: TryWork }): ReactElement {
  if (work.readOnly) {
    return (
      <p>
        This agent changes no files, so there is nothing to run or open yet: pick an option from the handoff note and
        say which in your note.
      </p>
    );
  }
  return work.runs ? (
    <p>
      <OpenPrototype path={work.prototype} /> Try it: <code>{work.command}</code> <CopyCommand command={work.command} />
    </p>
  ) : (
    <p>
      Try the work in <code>{work.path}</code> <CopyCommand command={work.command} />. The handoff note says how to run
      it.
    </p>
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
