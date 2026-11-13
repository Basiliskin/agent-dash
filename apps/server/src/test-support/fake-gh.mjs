#!/usr/bin/env node
// A stand-in for the GitHub CLI in tests. `gh pr create` prints a pull request URL, as the real one does.
//
// Environment:
//   FAKE_GH_RECORD  a file to write {args, cwd} into, so tests can check what the publisher passed
//   FAKE_GH_FAIL    "1" makes it fail
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (process.env.FAKE_GH_RECORD) writeFileSync(process.env.FAKE_GH_RECORD, JSON.stringify({ args, cwd: process.cwd() }));
if (process.env.FAKE_GH_FAIL === '1') {
  process.stderr.write('pull request create failed\n');
  process.exit(1);
}
process.stdout.write('Creating draft pull request\nhttps://github.com/owner/repo/pull/7\n');
