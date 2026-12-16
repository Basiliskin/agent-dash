import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The largest JSON body the server takes. A message may carry 10 files of up to 10 MB each, sent in base64, which
 * is a third larger than the files themselves.
 */
export const MAX_JSON_BODY = '140mb';

/**
 * Reads JSON bodies, up to {@link MAX_JSON_BODY} so a message's attachments fit. It is the only body parser: the app
 * is made with `bodyParser: false`, so a form-encoded body, which a page on another site can send without the
 * browser asking first, is never read.
 */
export function allowAttachmentBodies(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: MAX_JSON_BODY });
}
