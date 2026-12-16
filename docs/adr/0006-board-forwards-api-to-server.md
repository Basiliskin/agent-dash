# The board forwards /api to the server, which checks the host

The board's pages called the server at `http://localhost:4311`, which on a phone is the phone itself, and the server allowed that one other origin through CORS. Now the pages call relative `/api/…` paths and the board forwards them to the server on 127.0.0.1 (a Next rewrite), for every visitor, the Mac's browser included. The browser sees one address, so the server needs no CORS and the board works from whatever name it is reached by.

The server then answers a request only when the host it was sent to is `localhost`, `127.0.0.1` or `AGENT_BOARD_REMOTE_HOST`, compared without the port. It checks both `Host` and every entry of `X-Forwarded-Host`, and refuses with 403 before any route, the live stream included. Without that, a web page that points its own name at this machine (DNS rebinding) could call the server. Checking only the forwarded host is not enough: such a page can call port 4311 directly, where the request is same-origin, and send `X-Forwarded-Host: localhost` itself; its `Host` is still its own name. Through the board, `Host` is always `127.0.0.1:<server port>`. Next's forwarding sets `X-Forwarded-Host` to the host the board was sent to, over any the client sent (`next/dist/server/lib/router-utils/proxy-request.js`), so the check stays in the server and the board needs no middleware for it. `board-forwarding.e2e.test.ts` proves this against the built board.

The forwarding has to keep the live stream working:

- **Compression.** `next start` gzips responses, which would hold a stream's events back. Nest's live stream sends `Cache-Control: no-transform`, so it is passed on as it is written.
- **Timeout.** Next cuts a forwarded request after 30 s, and a card's stream can be quiet for longer. `experimental.proxyTimeout` is set to a day; 0 does not turn it off, since Next reads it as its 30 s default.
- **Reconnects.** When the stream drops and the browser reconnects, the card page loads the card again, so nothing sent in the gap is lost.
- **Body size.** Next forwards bodies only up to 10 MB, so `experimental.proxyClientMaxBodySize` is set to the server's own 140 MB, which a message's attachments need.

Next fixes a rewrite's destination when the board is built, so the board is built with the server's port in `AGENT_BOARD_SERVER_PORT` (`PORT` is `next start`'s own). Next also resolves `next.config.ts`'s imports from the folder it runs in, so `next` runs inside `apps/board`.

## Considered options

- **Keep CORS and an absolute server address.** Every device would need the server's own remote address, and the server would be published beside the board.
- **The host check in the board's middleware.** Needed only if the forwarding could not be trusted to pass the host on. It can, and a check in the server also covers callers that reach port 4311 directly.
- **Check only `X-Forwarded-Host`.** Bypassed by a rebinding page that calls the server directly, as above.

## Consequences

- The board listens on 127.0.0.1 only (`-H 127.0.0.1`). Through `/api` it reaches the server, which leaves this machine's requests open, and a host check stops only browsers: any device on the network could otherwise send `Host: localhost` with curl. A remote name, such as `tailscale serve`, forwards to localhost.
- `AGENT_BOARD_REMOTE_HOST` counts only when `AGENT_BOARD_PASSWORD_HASH` is set too; then the server asks for a login on requests for that host (`interface/http/login-check.ts`), and the server logs at start whether remote access is on. A request also needs the login when it carries `X-Forwarded-For`: `tailscale serve` picks the site by its TLS name and passes on whatever `Host` the client sent, so another device could send `Host: localhost`, but it always names the client in `X-Forwarded-For`, which the board's forwarding never adds. A 401 sends the board's pages to `/login`. How a user turns remote access on, with Tailscale, is the help article `docs/help/phone.md`.
- Callers on this machine that are not the board (the Board MCP, `npm run status`, webhook calls) still call port 4311 directly, with `Host: localhost`.
- The host check does not stop a page on another site from sending a write to `localhost`, since the browser then sends `Host: localhost` itself; a plain HTML form needs no CORS preflight. So the server reads only JSON bodies (it is made with `bodyParser: false` and adds the JSON parser alone), and refuses with 403, before any route, a write whose `Sec-Fetch-Site` is `cross-site` or `same-site` or whose `Origin` names another host (`interface/http/site-check.ts`). The board's own pages are same-origin through the forwarding, and callers that are not browsers send neither header.
- The forwarding e2e test builds the board, which adds about 10 s to the e2e run.
