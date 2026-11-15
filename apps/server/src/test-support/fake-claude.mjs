#!/usr/bin/env node
// A stand-in for the `claude` CLI in integration and e2e tests. It prints a recorded stream-json
// session line by line, so tests run the real runner without spending plan usage.
//
// Environment:
//   FAKE_CLAUDE_FIXTURE   which recording to print (a file in ./fixtures), default "success.jsonl"
//   FAKE_CLAUDE_RESUME_FIXTURE  what a resumed session (one with --resume) prints instead, default the same
//   FAKE_CLAUDE_DELAY_MS  pause between lines, default 0
//   FAKE_CLAUDE_EXIT      exit code after the last line, default 0
//   FAKE_CLAUDE_HANG      "1" keeps running before the `result` line, until killed, as a session still at work would
//   FAKE_CLAUDE_LINGER    "1" keeps running after the last line, until killed, as a session waiting on a
//                         background task it started would
//   FAKE_CLAUDE_RECORD    a file to write {args, cwd, env} into, so tests can check what the runner passed
//   FAKE_CLAUDE_COMMIT    "1" makes an empty commit in the working folder, as an agent that did work would
//   FAKE_CLAUDE_REPORT    text to write to REPORT.md in the working folder, as a general-work agent would
//   FAKE_CLAUDE_LISTEN    a port to leave an app listening on after the session ends, as an agent that started one would
//   FAKE_CLAUDE_DRAFT_FIXTURE  what a lesson-drafting call (one with --no-session-persistence) prints,
//                              default "lesson-draft.json"
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const idFlag = args.includes('--resume') ? '--resume' : '--session-id';
const sessionId = args[args.indexOf(idFlag) + 1] ?? 'no-session-id';
const record = process.env.FAKE_CLAUDE_RECORD;
if (record) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^(GIT_|npm_config_cache|XDG_CONFIG_HOME)/.test(key)),
  );
  writeFileSync(record, JSON.stringify({ args, cwd: process.cwd(), env }));
}

if (args.includes('--no-session-persistence')) {
  const draft = join(import.meta.dirname, 'fixtures', process.env.FAKE_CLAUDE_DRAFT_FIXTURE ?? 'lesson-draft.json');
  process.stdout.write(readFileSync(draft, 'utf8'));
  process.exit(0);
}

if (process.env.FAKE_CLAUDE_LISTEN !== undefined) {
  const app = `require('node:http').createServer((q, s) => s.end('app')).listen(${process.env.FAKE_CLAUDE_LISTEN}, '127.0.0.1')`;
  spawn(process.execPath, ['-e', app], { detached: true, stdio: 'ignore' }).unref();
  await sleep(300);
}
if (process.env.FAKE_CLAUDE_REPORT !== undefined) writeFileSync('REPORT.md', process.env.FAKE_CLAUDE_REPORT);
if (process.env.FAKE_CLAUDE_COMMIT === '1') execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'Fake work']);

const resumed = idFlag === '--resume' ? process.env.FAKE_CLAUDE_RESUME_FIXTURE : undefined;
const fixture = join(import.meta.dirname, 'fixtures', resumed ?? process.env.FAKE_CLAUDE_FIXTURE ?? 'success.jsonl');
const delay = Number(process.env.FAKE_CLAUDE_DELAY_MS ?? 0);
for (const line of readFileSync(fixture, 'utf8').split('\n').filter(Boolean)) {
  if (process.env.FAKE_CLAUDE_HANG === '1' && line.includes('"type":"result"')) await sleep(60_000);
  process.stdout.write(line.replaceAll('{{SESSION_ID}}', sessionId) + '\n');
  if (delay > 0) await sleep(delay);
}
if (process.env.FAKE_CLAUDE_HANG === '1' || process.env.FAKE_CLAUDE_LINGER === '1') await sleep(60_000);
process.exitCode = Number(process.env.FAKE_CLAUDE_EXIT ?? 0);
