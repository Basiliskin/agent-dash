// PostToolUse hook: lint the file Claude just edited and hand problems straight back.
// Exit 2 sends stderr to Claude as feedback; exit 0 stays silent.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const LINTED = /\.(ts|tsx|mjs|cjs)$/;
const SKIPPED = /(^|\/)(node_modules|dist|\.next|coverage|spike)\//;

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_input?.file_path;
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

if (typeof file !== 'string' || !LINTED.test(file)) process.exit(0);
const relative = path.relative(root, file);
if (relative.startsWith('..') || SKIPPED.test(relative)) process.exit(0);

spawnSync('npx', ['prettier', '--write', relative], { cwd: root, encoding: 'utf8' });
const lint = spawnSync('npx', ['eslint', '--max-warnings', '0', relative], { cwd: root, encoding: 'utf8' });
if (lint.status === 0) process.exit(0);

process.stderr.write(`ESLint found problems in ${relative}. Fix them before moving on:\n${lint.stdout}${lint.stderr}`);
process.exit(2);
