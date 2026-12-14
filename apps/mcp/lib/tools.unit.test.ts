import { describe, expect, it } from 'vitest';
import { callTool, TOOLS } from './tools.js';
import { detail, fakeBoard, tile } from './fixtures.test.js';

const CARDS = [tile('abc12345', 'needs_review'), tile('abd00000', 'backlog'), tile('ffff0000', 'running')];
const ROUTES = {
  '/cards': CARDS,
  '/cards/abc12345-0000-0000': detail(),
  '/projects': [{ id: 'p1', name: 'Shop', folder: '/r', archived: false }],
  '/templates': [],
  '/agents': [],
};

describe('TOOLS', () => {
  it('offers looking, making, starting and answering, and never merging, deleting or archiving', () => {
    expect(TOOLS.map((t) => t.name)).toEqual([
      'list_cards',
      'needs_you',
      'show_card',
      'list_choices',
      'add_project',
      'create_card',
      'move_to_ready',
      'approve',
      'send_back',
      'answer_questions',
      'ask_to_fix',
      'stop_at_checkpoint',
    ]);
    expect(TOOLS.find((t) => t.name === 'send_back')?.inputSchema.required).toEqual(['card', 'comment']);
    expect(TOOLS.find((t) => t.name === 'list_cards')?.inputSchema).toEqual({ type: 'object', properties: {} });
  });
});

describe('callTool', () => {
  it('looks at the board', async () => {
    const { api } = fakeBoard(ROUTES);
    expect((await callTool(api, 'list_cards')).text).toContain('abc12345 Card abc12345 [Needs review]');
    expect((await callTool(api, 'needs_you', {})).text).not.toContain('ffff0000');
    expect((await callTool(api, 'show_card', { card: 'abc1' })).text).toContain('Goal: Add removeItem');
    expect((await callTool(api, 'list_choices')).text).toContain('- Shop (p1): /r');
  });

  it('names a card by the start of its id, and refuses one it cannot tell apart', async () => {
    const { api } = fakeBoard(ROUTES);
    expect(await callTool(api, 'show_card', { card: 'ab' })).toEqual({
      text: 'More than one card starts with "ab": abc12345, abd00000',
      isError: true,
    });
    expect((await callTool(api, 'show_card', { card: 'zz' })).text).toBe(
      'No card on the board has an id starting with "zz"',
    );
    expect((await callTool(api, 'show_card', {})).text).toBe('card is needed');
  });

  it('answers a card with the command its tool stands for', async () => {
    const { api, posts } = fakeBoard(ROUTES);
    const card = 'abc12345';
    expect((await callTool(api, 'approve', { card })).text).toBe('Approved: Card (abc12345) is in Ready.');
    await callTool(api, 'approve', { card, note: 'Looks right' });
    await callTool(api, 'send_back', { card, comment: 'Fix it' });
    await callTool(api, 'answer_questions', { card, answers: ['A', 'B'] });
    await callTool(api, 'ask_to_fix', { card });
    await callTool(api, 'stop_at_checkpoint', { card, note: 'Not this' });
    await callTool(api, 'move_to_ready', { card: 'abd0' });
    const id = 'abc12345-0000-0000';
    expect(posts).toEqual([
      { path: `/cards/${id}/approve`, body: {} },
      { path: `/cards/${id}/approve`, body: { note: 'Looks right' } },
      { path: `/cards/${id}/reject`, body: { comment: 'Fix it' } },
      { path: `/cards/${id}/answers`, body: { answers: ['A', 'B'] } },
      { path: `/cards/${id}/fix`, body: {} },
      { path: `/cards/${id}/stop`, body: { note: 'Not this' } },
      { path: '/cards/abd00000-0000-0000/ready', body: {} },
    ]);
  });

  it('refuses answers that are not a list of text, and sends nothing', async () => {
    const { api, posts } = fakeBoard(ROUTES);
    for (const answers of [undefined, [], ['A', 2]]) {
      expect((await callTool(api, 'answer_questions', { card: 'abc1', answers })).text).toBe(
        'answers must be a list of text, one for each question',
      );
    }
    expect((await callTool(api, 'send_back', { card: 'abc1', comment: ' ' })).text).toBe('comment is needed');
    expect(posts).toEqual([]);
  });

  it('makes a card in a project named by name, and moves it to Ready when asked', async () => {
    const { api, posts } = fakeBoard(ROUTES);
    const made = await callTool(api, 'create_card', {
      title: 'Count items',
      goal: 'Add count',
      project: 'shop',
      template: 'build',
      ready: true,
    });
    expect(made.text).toBe('Made and moved to Ready: Card (new-card) is in Ready.');
    expect(posts).toEqual([
      { path: '/cards', body: { title: 'Count items', goal: 'Add count', template: 'build', projectId: 'p1' } },
      { path: '/cards/new-card/ready', body: undefined },
    ]);
  });

  it('sends no move to Ready for a card its project’s Backlog setting already moved there', async () => {
    const { api, posts } = fakeBoard(ROUTES, 'ready');
    const made = await callTool(api, 'create_card', { title: 'T', goal: 'G', project: 'shop', ready: true });
    expect(made.text).toBe('Made and moved to Ready: Card (new-card) is in Ready.');
    expect(posts.map((p) => p.path)).toEqual(['/cards']);
  });

  it('adds a project from a folder, and points to the setup template', async () => {
    const { api, posts } = fakeBoard(ROUTES);
    const added = await callTool(api, 'add_project', { name: 'Rentbook', folder: '/repos/rentbook' });
    expect(added.text).toBe(
      'Added project Rentbook (/repos/rentbook). To set it up for the board, make a card with the setup template in it.',
    );
    expect(posts).toEqual([{ path: '/projects', body: { name: 'Rentbook', folder: '/repos/rentbook' } }]);
    expect(TOOLS.find((t) => t.name === 'add_project')?.inputSchema.required).toEqual(['name', 'folder']);
  });

  it('makes a general card with one agent, or with a chain, and leaves it in Backlog', async () => {
    const { api, posts } = fakeBoard(ROUTES);
    expect((await callTool(api, 'create_card', { title: 'T', goal: 'G', agent: 'planner', general: true })).text).toBe(
      'Made: Card (new-card) is in Backlog.',
    );
    const tasks = [{ agent: 'builder', title: 'Build' }];
    await callTool(api, 'create_card', { title: 'T', goal: 'G', tasks, project: 'p1' });
    expect(posts.map((p) => p.body)).toEqual([
      { title: 'T', goal: 'G', agent: 'planner', work: 'general' },
      { title: 'T', goal: 'G', tasks, projectId: 'p1' },
    ]);
  });

  it('refuses a project it does not know, a tool that does not exist, and passes on the board’s refusals', async () => {
    const { api } = fakeBoard(ROUTES);
    expect((await callTool(api, 'create_card', { title: 'T', goal: 'G', project: 'Nope' })).text).toBe(
      'There is no project "Nope": list_choices shows them',
    );
    expect(await callTool(api, 'merge', {})).toEqual({ text: 'There is no tool "merge"', isError: true });
    const broken = fakeBoard({});
    expect(await callTool(broken.api, 'list_cards')).toEqual({ text: 'No route /cards', isError: true });
    // Something other than an Error, as a library might throw: its text is passed on.
    const odd = { toString: () => 'down' } as Error;
    expect((await callTool({ ...broken.api, get: () => Promise.reject(odd) }, 'list_cards')).text).toBe('down');
  });
});
