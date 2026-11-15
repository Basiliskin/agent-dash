#!/usr/bin/env node
// A stand-in for the GitHub CLI in tests. `gh pr create` prints a pull request URL, as the real one does.
//
// Environment:
//   FAKE_GH_RECORD   a file to write {args, cwd} into, so tests can check what the publisher passed
//   FAKE_GH_FAIL     "1" makes it fail
//   FAKE_GH_ANSWERS  a JSON file of {"<start of the arguments>": "<stdout>"}; the longest key the arguments start with
//                    answers, a key whose answer is null fails, and one whose answer is {"fail": "<stderr>"} fails
//                    printing that. Calls no key matches answer as `pr create` does.
//   FAKE_GH_LOG      a file each call's arguments are appended to, one JSON array per line
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (process.env.FAKE_GH_RECORD) writeFileSync(process.env.FAKE_GH_RECORD, JSON.stringify({ args, cwd: process.cwd() }));
if (process.env.FAKE_GH_LOG) appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify(args)}\n`);
if (process.env.FAKE_GH_FAIL === '1') {
  process.stderr.write('pull request create failed\n');
  process.exit(1);
}
if (process.env.FAKE_GH_ANSWERS) {
  const answers = JSON.parse(readFileSync(process.env.FAKE_GH_ANSWERS, 'utf8'));
  const joined = args.join(' ');
  const key = Object.keys(answers)
    .filter((start) => joined.startsWith(start))
    .sort((a, b) => b.length - a.length)[0];
  if (key !== undefined) {
    if (answers[key] === null) {
      process.stderr.write(`HTTP 404: ${joined}\n`);
      process.exit(1);
    }
    if (typeof answers[key] === 'object') {
      process.stderr.write(`${answers[key].fail}\n`);
      process.exit(1);
    }
    process.stdout.write(`${answers[key]}\n`);
    process.exit(0);
  }
}
process.stdout.write('Creating draft pull request\nhttps://github.com/owner/repo/pull/7\n');
