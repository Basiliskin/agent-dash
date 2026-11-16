'use client';

import type { MouseEvent, ReactElement } from 'react';
import type { ServerAction, Undo } from './use-server-action';

interface ActButtonProps {
  readonly server: ServerAction;
  /** Names this button's call, unique among the buttons sharing `server`. */
  readonly id: string;
  readonly label: string;
  /** What the button says while its call runs. */
  readonly busyLabel: string;
  readonly call: () => Promise<unknown>;
  readonly done?: () => void;
  /** Shown in a toast once the call succeeds. */
  readonly toast?: string;
  /** An Undo on the toast, for a call that can be taken back. */
  readonly undo?: Undo;
  readonly className?: string;
  readonly disabled?: boolean;
}

/**
 * A button that calls the server. While any call of `server` runs it takes no click, and the one that was clicked
 * says what it is doing, since some calls (a push, a pull request) take seconds.
 */
export function ActButton(props: ActButtonProps): ReactElement {
  const { server } = props;
  const mine = server.pending === props.id;
  return (
    <button
      type="button"
      className={props.className}
      disabled={server.busy || props.disabled === true}
      aria-busy={mine}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        server.act(props.call, {
          key: props.id,
          ...(props.done ? { done: props.done } : {}),
          ...(props.toast === undefined ? {} : { toast: props.toast }),
          ...(props.undo ? { undo: props.undo } : {}),
        });
      }}
    >
      {mine ? props.busyLabel : props.label}
    </button>
  );
}
