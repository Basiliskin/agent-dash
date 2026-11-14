'use client';

import { useState } from 'react';

export interface ServerAction {
  readonly busy: boolean;
  readonly error?: string;
  readonly act: (action: () => Promise<unknown>) => void;
}

/** Runs one server call at a time, keeping its error to show. The live feed shows what the call changed. */
export function useServerAction(onDone: () => void = () => undefined): ServerAction {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    action()
      .then(onDone, (e: unknown) => {
        setError(String(e));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return { busy, ...(error === undefined ? {} : { error }), act };
}
