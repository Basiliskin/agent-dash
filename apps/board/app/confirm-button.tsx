'use client';

import { useState, type ReactElement } from 'react';

interface ConfirmProps {
  readonly label: string;
  readonly ask: string;
  readonly busy: boolean;
  readonly onYes: () => void;
}

/** A button that asks once more, on the page, before it acts. Its clicks stay its own, so a tile is not picked. */
export function ConfirmButton(props: ConfirmProps): ReactElement {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        disabled={props.busy}
        onClick={(event) => {
          event.stopPropagation();
          setAsking(true);
        }}
      >
        {props.label}
      </button>
    );
  }
  return (
    <span
      className="confirm"
      onClick={(event) => {
        event.stopPropagation();
      }}
    >
      {props.ask}
      <button
        type="button"
        className="danger"
        disabled={props.busy}
        onClick={() => {
          setAsking(false);
          props.onYes();
        }}
      >
        Yes, {props.label.toLowerCase()}
      </button>
      <button
        type="button"
        onClick={() => {
          setAsking(false);
        }}
      >
        No
      </button>
    </span>
  );
}
