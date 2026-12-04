#!/usr/bin/env node
// The Board MCP: Claude Code or the Claude desktop app on this machine starts it, and it talks over standard input
// and output. Every tool calls the running board's REST API at AGENT_BOARD_URL; the rules live in the board.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { DEFAULT_BOARD_URL, httpBoardApi, type BoardApi } from '../lib/board-api.js';
import { callTool, TOOLS } from '../lib/tools.js';

/** The Board MCP's server over the given board, not yet connected to a client. */
export function boardMcp(api: BoardApi): McpServer {
  const mcp = new McpServer({ name: 'agent-board', version: '1.0.0' }, { capabilities: { tools: {} } });
  // The tools are plain JSON Schema, so they are listed and called through the protocol's own requests.
  mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...TOOLS] }));
  mcp.server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await callTool(api, request.params.name, request.params.arguments);
    return { content: [{ type: 'text', text: result.text }], ...(result.isError ? { isError: true } : {}) };
  });
  return mcp;
}

// Started as a program (not imported by a test): serve the board at AGENT_BOARD_URL over standard input and output.
const started = process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (started) {
  const api = httpBoardApi(process.env['AGENT_BOARD_URL'] ?? DEFAULT_BOARD_URL, fetch);
  await boardMcp(api).connect(new StdioServerTransport());
}
