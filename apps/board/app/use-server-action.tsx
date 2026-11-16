'use client';

import { useState } from 'react';
import { useToast } from './toast';

interface ActOptions {
  /** Which button started the call, so that button alone says it is working. */
  readonly key?: string;
  /** Runs after the call succeeds, before the hook's own `onDone`. */
  readonly done?: () => void;
  /** Shown in a toast once the call succeeds, for a button whose result is not plain to see. */
  readonly toast?: string;
  /** An Undo on that toast: the call that takes it back, and the toast once it has. */
  readonly undo?: Undo;
}

export interface Undo {
  readonly call: () => Promise<unknown>;
  readonly toast: string;
}

type Act = (action: () => Promise<unknown>, options?: ActOptions) => void;

export interface ServerAction {
  /** A call is running: every button using this hook takes no second click until the server answers. */
  readonly busy: boolean;
  /** The key of the button whose call is running. */
  readonly pending?: string;
  readonly error?: string;
  readonly act: Act;
}

/**
 * Runs one server call at a time, keeping its error to show. The live feed shows what the call changed, and a
 * button can also confirm its success in a toast.
 */
export function useServerAction(onDone: () => void = () => undefined): ServerAction {
  const show = useToast();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const act: Act = (action, options = {}) => {
    if (pending !== undefined) return;
    setPending(options.key ?? 'action');
    setError(undefined);
    action()
      .then(
        () => {
          const { undo } = options;
          const undoAction = undo && {
            label: 'Undo',
            run: () => {
              act(undo.call, { toast: undo.toast });
            },
          };
          if (options.toast !== undefined) show(options.toast, 'ok', undoAction);
          options.done?.();
          onDone();
        },
        (e: unknown) => {
          setError(e instanceof Error ? e.message : String(e));
        },
      )
      .finally(() => {
        setPending(undefined);
      });
  };
  return {
    busy: pending !== undefined,
    ...(pending === undefined ? {} : { pending }),
    ...(error === undefined ? {} : { error }),
    act,
  };
}
