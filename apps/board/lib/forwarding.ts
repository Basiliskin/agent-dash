/** The path the board's pages call the server at: the board forwards it, so the browser sees one address. */
export const API_PREFIX = '/api';

/**
 * How long a forwarded request may stay open: a day, so a card's quiet live stream is not cut. Next takes 0 as its
 * own default of 30 seconds, so it must be a real number.
 */
export const PROXY_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * The largest request body the board forwards, the same as the server's own limit (`MAX_JSON_BODY`): a message's
 * attachments are sent in it. Next forwards only 10 MB unless told otherwise.
 */
export const PROXY_MAX_BODY: `${number}mb` = '140mb';

export interface Forwarding {
  readonly rewrites: readonly { readonly source: string; readonly destination: string }[];
  readonly proxyTimeout: number;
  readonly proxyClientMaxBodySize: `${number}mb`;
  readonly distDir: string;
}

/**
 * Forwards `/api/…` to the server on this machine. Next fixes the destination when the board is built, so the board
 * is built with the server's port in `AGENT_BOARD_SERVER_PORT` (default 4311); `PORT` is the board's own.
 * `AGENT_BOARD_BOARD_DIST` builds the board into another folder, so a test does not clash with a running board.
 */
export function serverForwarding(env: Record<string, string | undefined>): Forwarding {
  const port = env['AGENT_BOARD_SERVER_PORT'] ?? '4311';
  return {
    rewrites: [{ source: `${API_PREFIX}/:path*`, destination: `http://127.0.0.1:${port}/:path*` }],
    proxyTimeout: PROXY_TIMEOUT_MS,
    proxyClientMaxBodySize: PROXY_MAX_BODY,
    distDir: env['AGENT_BOARD_BOARD_DIST'] ?? '.next',
  };
}
