import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fakeBoard, tile } from '../lib/fixtures.test.js';
import { boardMcp } from './main.js';

/** A client connected to the Board MCP over a fake board, as Claude Code would be over standard input and output. */
async function connected() {
  const { api } = fakeBoard({ '/cards': [tile('abc12345', 'needs_review')] });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await boardMcp(api).connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('boardMcp', () => {
  it('lists the tools and answers a call over the MCP protocol', async () => {
    const client = await connected();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('needs_you');
    expect(await client.callTool({ name: 'needs_you', arguments: {} })).toEqual({
      content: [{ type: 'text', text: '- abc12345 Card abc12345 [Needs review]' }],
    });
    expect(await client.callTool({ name: 'merge' })).toEqual({
      content: [{ type: 'text', text: 'There is no tool "merge"' }],
      isError: true,
    });
    await client.close();
  });
});
