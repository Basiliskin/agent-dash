/** The board's login page, where any 401 from the server sends the user. */
export const LOGIN_PAGE = '/login';

/** Any origin will do: only paths on the board's own are kept. */
const BOARD_ORIGIN = 'http://board.invalid';

/**
 * Where to go back to after logging in: a path on the board, with its query and hash, or `/` for anything else, so
 * the login page cannot be used to send someone to another site (`//evil.example`, `/\evil.example`, a full URL).
 */
export function safeNext(next: string | null | undefined): string {
  if (next?.startsWith('/') !== true) return '/';
  let url: URL;
  try {
    url = new URL(next, BOARD_ORIGIN);
  } catch {
    return '/';
  }
  if (url.origin !== BOARD_ORIGIN || url.pathname === LOGIN_PAGE) return '/';
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The login page, set to come back to `pathAndQuery` afterwards. */
export function loginUrl(pathAndQuery: string): string {
  return `${LOGIN_PAGE}?next=${encodeURIComponent(safeNext(pathAndQuery))}`;
}

/** Where a page goes after the server answered `status`: the login page on a 401, unless it is already there. */
export function loginRedirect(
  status: number,
  location: { readonly pathname: string; readonly search: string },
): string | undefined {
  if (status !== 401 || location.pathname === LOGIN_PAGE) return undefined;
  return loginUrl(`${location.pathname}${location.search}`);
}

/** Every page but the login page sits in the board's shell, whose sidebar calls the server every few seconds. */
export function showsShell(pathname: string): boolean {
  return pathname !== LOGIN_PAGE;
}
