import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requestHostAllowed } from '../../domain/request-host.js';

/** What a refused request is told. */
export const FOREIGN_HOST_MESSAGE =
  'This server only answers requests sent to localhost, 127.0.0.1 or the board’s remote host.';

/**
 * Refuses, with 403 and before any route, a request whose `Host` or `X-Forwarded-Host` names another host, so a page
 * from another site that points its own name at this machine (DNS rebinding) cannot call the server.
 */
export function refuseForeignHosts(app: NestExpressApplication, remoteHost: string | undefined): void {
  app.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const forwardedHost = request.headersDistinct['x-forwarded-host']?.join(',');
    if (requestHostAllowed(request.headers.host, forwardedHost, remoteHost)) {
      next();
      return;
    }
    response.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ statusCode: 403, message: FOREIGN_HOST_MESSAGE }));
  });
}
