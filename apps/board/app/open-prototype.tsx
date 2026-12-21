import type { ReactElement } from 'react';
import { SERVER_URL } from './server-api';

/**
 * Opens the HTML prototype a task built in a new tab, served by the server from the task's branch through the board's
 * own address, so it opens from the phone too. `path` is where the server serves it, from `prototypePath`.
 */
export function OpenPrototype({ path }: { readonly path: string | undefined }): ReactElement | null {
  if (path === undefined) return null;
  return (
    <a className="button" href={`${SERVER_URL}${path}`} target="_blank" rel="noreferrer">
      Open prototype
    </a>
  );
}
