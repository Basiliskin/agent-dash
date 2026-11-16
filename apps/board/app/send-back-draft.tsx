'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { SendBackDraft } from '@agent-board/events';
import { draftNote } from '../lib/send-back-draft';

/**
 * Puts the server's send-back draft for a failed task in the empty comment box once it is written, and says so. Text
 * the user wrote is never overwritten: they are offered the draft instead.
 */
export function SendBackDraftNote({
  draft,
  comment,
  onComment,
}: {
  readonly draft: SendBackDraft | undefined;
  readonly comment: string;
  readonly onComment: (comment: string) => void;
}): ReactElement | null {
  const [handled, setHandled] = useState<string>();
  const note = draftNote(draft, comment, handled);
  const draftId = draft?.id;
  const typed = comment.trim() !== '';
  useEffect(() => {
    if (draftId === undefined || handled === draftId) return;
    if (note.kind === 'fill') onComment(note.comment);
    if (note.kind === 'fill' || typed) setHandled(draftId);
  }, [draftId, handled, note, typed, onComment]);
  if (note.kind === 'writing') return <p className="send-back-draft">Writing a suggested comment…</p>;
  if (note.kind === 'suggested') {
    return <p className="send-back-draft">Suggested from the failed session · {note.cost}. Edit it before sending.</p>;
  }
  if (note.kind !== 'offer') return null;
  return (
    <p className="send-back-draft">
      A suggested comment is ready.{' '}
      <button
        type="button"
        className="link"
        title={note.comment}
        onClick={() => {
          onComment(note.comment);
        }}
      >
        {note.label}
      </button>
    </p>
  );
}
