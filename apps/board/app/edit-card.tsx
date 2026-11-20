'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { canEdit, canSaveEdit } from '../lib/edit-card';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import type { ServerAction } from './use-server-action';

interface EditCardProps {
  readonly card: CardDetailView;
  readonly server: ServerAction;
  /** The form's class: a box that floats below the card page's header, or one in the Board's panel. */
  readonly formClassName: string;
}

interface FormProps {
  readonly card: CardDetailView;
  readonly server: ServerAction;
  readonly className: string;
  readonly onClose: () => void;
}

/** Edit, on a queued card: opens a form for its title and goal, saved before the card starts. */
export function EditCard({ card, server, formClassName }: EditCardProps): ReactElement | null {
  const [open, setOpen] = useState(false);
  if (!canEdit(card)) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        disabled={server.busy}
        onClick={() => {
          setOpen(!open);
        }}
      >
        Edit
      </button>
      {open && (
        <EditForm
          card={card}
          server={server}
          className={formClassName}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** The card's title and goal to change, with Save once they differ from what it has. */
function EditForm({ card, server, className, onClose }: FormProps): ReactElement {
  const [title, setTitle] = useState(card.title);
  const [goal, setGoal] = useState(card.goal);
  return (
    <div className={`edit-card ${className}`} role="dialog" aria-label="Edit card">
      <label>
        Title
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
      </label>
      <label>
        Goal
        <textarea
          rows={8}
          value={goal}
          onChange={(e) => {
            setGoal(e.target.value);
          }}
        />
      </label>
      <div className="send-back-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActButton
          server={server}
          id={`edit:${card.id}`}
          label="Save"
          busyLabel="Saving…"
          toast="Card saved"
          className="primary"
          disabled={!canSaveEdit(card, title, goal)}
          call={() => serverApi.editCard(card.id, title, goal)}
          done={onClose}
        />
      </div>
    </div>
  );
}
