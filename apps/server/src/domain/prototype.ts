import type { Card, Task } from './card.js';
import { tryItCommand } from './checkpoint.js';

/**
 * The HTML file a `Try it` command opens, by its path from the root of the task's branch: `open <file>.html`, alone or
 * after `cd <folder> &&` into a folder of the branch. Nothing for any other command, or a path that leaves the branch.
 */
export function prototypeFile(command: string | undefined): string | undefined {
  const found = OPEN_COMMAND.exec((command ?? '').trim());
  if (found === null) return undefined;
  const [, , folder, , file] = found;
  return branchPath(folder === undefined ? String(file) : `${folder}/${String(file)}`);
}

/** `open <file>.html`, quoted or not, alone or after `cd <folder> &&`. */
const OPEN_COMMAND = /^(?:cd\s+(['"]?)([^'"&]+?)\1\s*&&\s*)?open\s+(['"]?)([^'"&]+?\.html?)\3$/i;

/**
 * The path as git names it inside a branch, `a/b.css`, or nothing when it starts at the root of the disk or the home
 * folder, or goes up out of the branch with `..`. `.` and empty parts are dropped.
 */
export function branchPath(path: string): string | undefined {
  if (/^[/~]|[\\\0]/.test(path)) return undefined;
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0 || parts.includes('..')) return undefined;
  return parts.join('/');
}

/**
 * The HTML prototype the board can open for a finished task: its `Try it` command opens one, the card works on a repo,
 * the task has a branch to read it from, and its agent changes files. Nothing otherwise.
 */
export function prototypeOf(card: Card, task: Task, changesFiles: boolean): string | undefined {
  if (card.work.kind !== 'repo' || task.branch === undefined || !changesFiles) return undefined;
  return prototypeFile(tryItCommand(task.handoffNote));
}

/** What a prototype's file is served as, from its extension: the page, its styles, scripts, pictures and fonts. */
export function prototypeMediaType(path: string): string {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  return MEDIA_TYPES[extension] ?? 'application/octet-stream';
}

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
};
