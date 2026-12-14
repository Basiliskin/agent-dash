/** The hosts the server answers on this machine, whatever else is set. */
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** The hostname of a `Host`-style header, lower case and without its port: `[::1]:4311` gives `::1`. */
export function hostname(header: string): string {
  const host = header.trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  const colon = host.indexOf(':');
  return colon === -1 ? host : host.slice(0, colon);
}

/** True when the header names `localhost`, `127.0.0.1` or the remote host, on any port. */
export function isAllowedHost(header: string | undefined, remoteHost: string | undefined): boolean {
  if (header === undefined) return false;
  const name = hostname(header);
  if (name === '') return false;
  return LOCAL_HOSTS.includes(name) || name === remoteHost?.toLowerCase();
}

/**
 * A request is answered only when the host it was sent to is allowed, both in `Host` and in every entry of
 * `X-Forwarded-Host`. The board's forwarding sets `X-Forwarded-Host` to the host the board was sent to; a DNS
 * rebinding page that calls the server directly sends a foreign `Host`, and may add its own `X-Forwarded-Host`.
 */
export function requestHostAllowed(
  host: string | undefined,
  forwardedHost: string | undefined,
  remoteHost: string | undefined,
): boolean {
  if (!isAllowedHost(host, remoteHost)) return false;
  if (forwardedHost === undefined) return true;
  return forwardedHost.split(',').every((entry) => isAllowedHost(entry, remoteHost));
}
