// Calls the server the way e2e tests need to, and is not a test suite itself:
// `rawGet` sends any Host header, which `fetch` replaces with the URL's own; `watchLive` reads a card's live stream.
import { request } from 'node:http';
import type { LiveItem } from '@agent-board/events';

export interface RawAnswer {
  readonly status: number;
  readonly body: string;
}

/** A GET with the given headers, `Host` included, read to the end; a stream's first chunk is enough. */
export function rawGet(url: string, headers: Record<string, string>): Promise<RawAnswer> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
        if (res.headers['content-type']?.includes('text/event-stream') === true) {
          req.destroy();
          resolve({ status: res.statusCode ?? 0, body });
        }
      });
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/** A live item and when it arrived, in milliseconds since the stream opened. */
export interface TimedItem {
  readonly item: LiveItem;
  readonly at: number;
}

/**
 * Collects live items, with when each arrived, from the card's stream at `liveUrl` until `until` returns true.
 * `act` runs once the stream is open.
 */
export async function watchLive(
  liveUrl: string,
  until: (items: LiveItem[]) => boolean,
  act: () => Promise<unknown>,
): Promise<{ readonly contentType: string | null; readonly timed: TimedItem[] }> {
  const controller = new AbortController();
  const started = Date.now();
  const response = await fetch(liveUrl, { signal: controller.signal });
  if (!response.body) throw new Error('no stream body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const timed: TimedItem[] = [];
  void act();
  let buffer = '';
  while (!until(timed.map((t) => t.item))) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const data = frame.split('\n').find((l) => l.startsWith('data: '));
      if (data) timed.push({ item: JSON.parse(data.slice(6)) as LiveItem, at: Date.now() - started });
    }
  }
  controller.abort();
  return { contentType: response.headers.get('content-type'), timed };
}
