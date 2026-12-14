'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { safeNext } from '../../lib/login';
import { logIn } from '../server-api';

/** The password field; after a login it goes back to the page that needed it. */
export function LoginForm(): ReactElement {
  const next = safeNext(useSearchParams().get('next'));
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await logIn(password);
      window.location.assign(next);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="ui login-page">
      <form
        className="login-form"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <h1>Agent Board</h1>
        <label htmlFor="board-password">Password</label>
        <input
          id="board-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        {error === undefined ? null : (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy || password === ''}>
          Log in
        </button>
      </form>
    </main>
  );
}
