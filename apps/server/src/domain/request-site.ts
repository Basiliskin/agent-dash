import { isAllowedHost } from './request-host.js';

/** Methods that only read: a page on another site may still cause them, as a link or an image would. */
const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/** What a browser says in `Sec-Fetch-Site` when the page that sent the request is on another site. */
const OTHER_SITES = ['cross-site', 'same-site'];

/**
 * True when a browser sent a request that changes something from a page on another site: `Sec-Fetch-Site` says
 * `cross-site` or `same-site` (another port on localhost counts as the same site), or `Origin` names a host other
 * than `localhost`, `127.0.0.1` or the remote host. The board's own pages are same-origin, since the board forwards
 * `/api`; callers that are not browsers (the Board MCP, webhook calls, curl) send neither header.
 */
export function crossSiteWrite(
  method: string | undefined,
  fetchSite: string | undefined,
  origin: string | undefined,
  remoteHost: string | undefined,
): boolean {
  if (READ_METHODS.includes((method ?? 'GET').toUpperCase())) return false;
  if (fetchSite !== undefined && OTHER_SITES.includes(fetchSite.trim().toLowerCase())) return true;
  if (origin === undefined) return false;
  return !isAllowedHost(originHost(origin), remoteHost);
}

/** The `host[:port]` of an `Origin` header, or undefined for `null` and anything that is not a URL. */
function originHost(origin: string): string | undefined {
  try {
    return new URL(origin.trim()).host || undefined;
  } catch {
    return undefined;
  }
}
