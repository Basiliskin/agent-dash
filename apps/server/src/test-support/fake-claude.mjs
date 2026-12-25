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
//   FAKE_CLAUDE_RECORD    a file to write {args, cwd, env, settings} into, so tests can check what the runner passed
//                         (env: the GIT_, npm cache, XDG config, temp folder, FAKE_SECRET_ and password hash variables)
//                         (settings: the contents of the --settings file; mcp: a briefing's --mcp-config file)
//   FAKE_CLAUDE_COMMIT    "1" makes an empty commit in the working folder, as an agent that did work would
//   FAKE_CLAUDE_REPORT    text to write to REPORT.md in the working folder, as a general-work agent would
//   FAKE_CLAUDE_LISTEN    a port to leave an app listening on after the session ends, as an agent that started one would
//   FAKE_CLAUDE_LEAVE     a file to write the pid of a process left running, in a process group of its own, after the
//                         session ends, as an emulator an agent started from Bash would be
//   FAKE_CLAUDE_DRAFT_FIXTURE  what a lesson-drafting call (one with --no-session-persistence) prints,
//                              default "lesson-draft.json"
//   FAKE_CLAUDE_SEND_BACK_FIXTURE  what a send-back drafting call (a one-turn call whose prompt asks for a <comment>)
//                              prints, default "send-back-draft.json"
//   FAKE_CLAUDE_ANALYSIS_FIXTURE  what a failure analysis (one whose --settings file ends in failure-analysis.json)
//                              prints, default "analysis-checker.json". "{{LINE}}" in it becomes the id of the first
//                              session line in the prompt, so its evidence names a line the failed session has.
//   FAKE_CLAUDE_BRIEFING_FIXTURE  what a briefing's session (one with --max-budget-usd) prints, default "briefing.jsonl"
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const idFlag = args.includes('--resume') ? '--resume' : '--session-id';
const sessionId = args[args.indexOf(idFlag) + 1] ?? 'no-session-id';
const briefing = args.includes('--max-budget-usd');
const record = process.env.FAKE_CLAUDE_RECORD;
if (record) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(GIT_|npm_config_cache|XDG_CONFIG_HOME|FAKE_SECRET_|AGENT_BOARD_PASSWORD_HASH|AGENT_BOARD_ENV_FILE|AGENT_BOARD_SOCKET_DIR|CLAUDE_CODE_TMPDIR)/.test(
        key,
      ),
    ),
  );
  const settingsFile = args.includes('--settings') ? args[args.indexOf('--settings') + 1] : undefined;
  const mcpFile = briefing ? readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8') : undefined;
  const settings = settingsFile?.endsWith('.json') ? JSON.parse(readFileSync(settingsFile, 'utf8')) : undefined;
  writeFileSync(
    record,
    JSON.stringify({ args, cwd: process.cwd(), env, settings, mcp: mcpFile && JSON.parse(mcpFile) }),
  );
}

if (args.some((arg) => arg.endsWith('failure-analysis.json'))) {
  const name = process.env.FAKE_CLAUDE_ANALYSIS_FIXTURE ?? 'analysis-checker.json';
  const prompt = args[args.indexOf('-p') + 1] ?? '';
  const line = /<session>\n\[([^\]]+)\]/.exec(prompt)?.[1] ?? 'no-line';
  process.stdout.write(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8').replaceAll('{{LINE}}', line));
  process.exit(0);
}

if (args.includes('--no-session-persistence') && args.some((arg) => arg.includes('inside <comment></comment>'))) {
  const name = process.env.FAKE_CLAUDE_SEND_BACK_FIXTURE ?? 'send-back-draft.json';
  process.stdout.write(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8'));
  process.exit(0);
}

if (args.includes('--no-session-persistence') && !briefing) {
  const draft = join(import.meta.dirname, 'fixtures', process.env.FAKE_CLAUDE_DRAFT_FIXTURE ?? 'lesson-draft.json');
  process.stdout.write(readFileSync(draft, 'utf8'));
  process.exit(0);
}

if (process.env.FAKE_CLAUDE_LISTEN !== undefined) {
  const app = `require('node:http').createServer((q, s) => s.end('app')).listen(${process.env.FAKE_CLAUDE_LISTEN}, '127.0.0.1')`;
  spawn(process.execPath, ['-e', app], { detached: true, stdio: 'ignore' }).unref();
  await sleep(300);
}
if (process.env.FAKE_CLAUDE_LEAVE !== undefined) {
  const left = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], {
    detached: true,
    stdio: 'ignore',
  });
  writeFileSync(process.env.FAKE_CLAUDE_LEAVE, String(left.pid));
  left.unref();
}
if (process.env.FAKE_CLAUDE_REPORT !== undefined) writeFileSync('REPORT.md', process.env.FAKE_CLAUDE_REPORT);
if (process.env.FAKE_CLAUDE_COMMIT === '1') execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'Fake work']);

const resumed = idFlag === '--resume' ? process.env.FAKE_CLAUDE_RESUME_FIXTURE : undefined;
const usual = briefing
  ? (process.env.FAKE_CLAUDE_BRIEFING_FIXTURE ?? 'briefing.jsonl')
  : (process.env.FAKE_CLAUDE_FIXTURE ?? 'success.jsonl');
const fixture = join(import.meta.dirname, 'fixtures', resumed ?? usual);
const delay = Number(process.env.FAKE_CLAUDE_DELAY_MS ?? 0);
for (const line of readFileSync(fixture, 'utf8').split('\n').filter(Boolean)) {
  if (process.env.FAKE_CLAUDE_HANG === '1' && line.includes('"type":"result"')) await sleep(60_000);
  process.stdout.write(line.replaceAll('{{SESSION_ID}}', sessionId) + '\n');
  if (delay > 0) await sleep(delay);
}
if (process.env.FAKE_CLAUDE_HANG === '1' || process.env.FAKE_CLAUDE_LINGER === '1') await sleep(60_000);
process.exitCode = Number(process.env.FAKE_CLAUDE_EXIT ?? 0);
