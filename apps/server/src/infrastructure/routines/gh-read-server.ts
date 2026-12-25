// The one way a routine's agent reaches GitHub: an MCP server with a single tool, which runs `gh` with arguments
// domain/gh-reads.ts allows and refuses any others. The agent has no shell, so nothing it does can go around this.
// `claude` starts it as a program, `node gh-read-server.js <gh>`, and talks to it over standard input and output.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { devNull } from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { LocalToolServer } from '../../application/tool-server-ports.js';
import { GH_READS, ghReadProblem } from '../../domain/gh-reads.js';

const PROGRAM = fileURLToPath(import.meta.url);
const TOOL = 'gh';
const CALL_TIMEOUT_MS = 60_000;
/** The most of one answer the agent gets, in characters: a long diff is cut, and says so. */
export const MAX_OUTPUT = 60_000;

const DESCRIPTION = `Runs the GitHub CLI to read. Allowed commands and flags:
${Object.entries(GH_READS)
  .map(([command, flags]) => `gh ${command}: ${flags.map((flag) => `--${flag}`).join(' ')}`)
  .join('\n')}
It reaches github.com only. --repo takes one owner/name, and every command needs it but the searches and those given an item's address. Name a pull request or issue by its number or address.`;

/** The server's entry in a session's MCP config. */
export function ghReadServer(ghBin: string): LocalToolServer {
  return {
    name: 'github',
    kind: 'local',
    tools: [TOOL],
    perProject: false,
    command: process.execPath,
    args: [PROGRAM, ghBin],
    env: {},
  };
}

/** The MCP server over the given `gh`, not yet connected to a client. */
export function ghReadMcp(ghBin: string): McpServer {
  const mcp = new McpServer({ name: 'agent-board-github', version: '1.0.0' }, { capabilities: { tools: {} } });
  mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      {
        name: TOOL,
        description: DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            args: {
              type: 'array',
              items: { type: 'string' },
              description: 'gh’s arguments, one each: ["pr", "list", "--repo", "owner/name", "--limit", "20"]',
            },
          },
          required: ['args'],
        },
      },
    ],
  }));
  mcp.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { text, failed } = await call(ghBin, params.name, params.arguments?.['args']);
    return { content: [{ type: 'text', text }], ...(failed ? { isError: true } : {}) };
  });
  return mcp;
}

async function call(ghBin: string, tool: string, args: unknown): Promise<{ text: string; failed: boolean }> {
  if (tool !== TOOL) return { text: `There is no tool "${tool}"`, failed: true };
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string')) {
    return { text: '"args" must be a list of text', failed: true };
  }
  const problem = ghReadProblem(args);
  return problem === undefined ? runGh(ghBin, args) : { text: problem, failed: true };
}

function runGh(ghBin: string, args: string[]): Promise<{ text: string; failed: boolean }> {
  // The user's own GH_HOST or GH_REPO could otherwise point it at another host than github.com.
  const host = { GH_HOST: 'github.com', GH_REPO: undefined };
  // No checkout either: this runs in a folder that may be inside the board's own, whose repo `gh` would read.
  const noCheckout = { GIT_DIR: devNull };
  const env = { ...process.env, ...host, ...noCheckout, GH_PROMPT_DISABLED: '1', GH_PAGER: 'cat', NO_COLOR: '1' };
  return new Promise((resolve) => {
    const options = { env, timeout: CALL_TIMEOUT_MS, maxBuffer: 50 * 1024 * 1024 };
    execFile(ghBin, args, options, (error, stdout, stderr) => {
      // `gh pr checks` exits with a code of its own while checks fail or run, and still prints them.
      const text = `${stdout}${error === null ? '' : `\n${stderr.trim() || error.message}`}`.trim();
      const cut = text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n[Cut here: ask for less]` : text;
      resolve({ text: cut === '' ? 'Nothing found' : cut, failed: error !== null && stdout.trim() === '' });
    });
  });
}

// Started as a program (not imported): serve the `gh` it was given.
const [, started, ghBin] = process.argv;
if (started !== undefined && ghBin !== undefined && realpathSync(started) === PROGRAM) {
  await ghReadMcp(ghBin).connect(new StdioServerTransport());
}
