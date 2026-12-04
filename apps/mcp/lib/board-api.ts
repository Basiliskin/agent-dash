/** The running board's REST API, as the Board MCP uses it. */
export interface BoardApi {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
}

/** Where the board's server listens when `AGENT_BOARD_URL` is not set: the port `npm run dev` gives it. */
export const DEFAULT_BOARD_URL = 'http://localhost:4311';

/**
 * The board's REST API at `baseUrl`, called with `fetch`. A refused request throws the server's own message; a board
 * that is not running throws one that says so.
 */
export function httpBoardApi(baseUrl: string, fetchFn: typeof fetch): BoardApi {
  const root = baseUrl.replace(/\/+$/, '');
  const call = async <T>(path: string, init: RequestInit): Promise<T> => {
    let response: Response;
    try {
      response = await fetchFn(`${root}${path}`, init);
    } catch {
      throw new Error(`The board is not running at ${root}: start it with \`npm run dev\` in the agent-board repo`);
    }
    const text = await response.text();
    if (!response.ok) throw new Error(failureMessage(response.status, text));
    return JSON.parse(text) as T;
  };
  return {
    get: (path) => call(path, { method: 'GET' }),
    post: (path, body) =>
      call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
  };
}

/** What the board said when it refused a request: its message, or the status when it gave none. */
export function failureMessage(status: number, body: string): string {
  try {
    const { message } = JSON.parse(body) as { message?: unknown };
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.join('; ');
  } catch {
    // Not JSON: the text itself, when there is any, says what went wrong.
  }
  return body.trim() === '' ? `The board answered ${String(status)}` : body.trim();
}
