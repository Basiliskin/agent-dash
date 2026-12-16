import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { crossSiteWrite } from '../../domain/request-site.js';

/** What a refused request is told. */
export const CROSS_SITE_MESSAGE = 'This server takes changes only from the board’s own pages, not from other sites.';

/**
 * Refuses, with 403 and before any route, a request that changes something when a browser sent it from a page on
 * another site. A plain HTML form on any site can post to localhost without the browser asking first, and the host
 * check lets it through, since the browser sends `Host: localhost`.
 */
export function refuseCrossSiteWrites(app: NestExpressApplication, remoteHost: string | undefined): void {
  app.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const fetchSite = request.headersDistinct['sec-fetch-site']?.join(',');
    if (!crossSiteWrite(request.method, fetchSite, request.headers.origin, remoteHost)) {
      next();
      return;
    }
    response.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ statusCode: 403, message: CROSS_SITE_MESSAGE }));
  });
}
