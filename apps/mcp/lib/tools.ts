import type {
  AgentView,
  CardDetailView,
  CardSummaryView,
  CardTileView,
  ProjectView,
  TemplateView,
} from '@agent-board/events';
import type { BoardApi } from './board-api.js';
import { describeCard, describeChoices, describeDone, describeNeedsYou, describeTiles, shortId } from './describe.js';

/** A tool as the MCP client lists it: what it does and the JSON Schema of its arguments. */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    type: 'object';
    properties: Record<string, object>;
    required?: string[];
  };
}

/** What a tool call gives back: text for the client, marked as an error when the board refused or could not. */
export interface ToolResult {
  readonly text: string;
  readonly isError?: true;
}

type Args = Record<string, unknown>;

const CARD = { type: 'string', description: 'The card: its id, or the start of it as list_cards shows it' };
const TEXT = { type: 'string' };

/** Every tool the Board MCP offers. Nothing here merges a pull request or deletes or archives a card. */
export const TOOLS: readonly ToolDefinition[] = [
  tool('list_cards', 'Every card on the board with its column and, while it waits on you, why.', {}),
  tool('needs_you', 'The cards waiting on you in Needs review, each with why.', {}),
  tool(
    'show_card',
    'One card in full: goal, tasks, last handoff note and, while it waits on you, why and the tools that answer it.',
    { card: CARD },
    ['card'],
  ),
  tool('list_choices', 'The projects, templates and agents a new card can use.', {}),
  tool(
    'add_project',
    'Adds a project from a git repo folder on this machine, as the Projects page does. It never changes or archives one.',
    {
      name: TEXT,
      folder: { type: 'string', description: 'The repo folder, an absolute path on this machine' },
      description: { type: 'string', description: 'What the project is, told to its agents' },
    },
    ['name', 'folder'],
  ),
  tool(
    'create_card',
    'Makes a card in Backlog with a template, one agent or a chain of tasks (only one of the three), and moves it to Ready when ready is true.',
    {
      title: TEXT,
      goal: { type: 'string', description: 'What the card should achieve, for its agents' },
      project: { type: 'string', description: 'The project, by name or id; the board picks one when left out' },
      template: TEXT,
      agent: TEXT,
      tasks: {
        type: 'array',
        items: { type: 'object', properties: { agent: TEXT, title: TEXT }, required: ['agent', 'title'] },
      },
      general: { type: 'boolean', description: 'General work, with no repo, instead of repo work' },
      ready: { type: 'boolean', description: 'Move the card to Ready at once, so it starts when a slot is free' },
    },
    ['title', 'goal'],
  ),
  tool('move_to_ready', 'Moves a Backlog card to Ready, so it starts when a slot is free.', { card: CARD }, ['card']),
  tool(
    'approve',
    'Approves a card in Needs review: applies its plan edits, passes its checkpoint (a note is needed there), goes on past blocking findings, or, at the end of its chain, publishes its work.',
    { card: CARD, note: { type: 'string', description: 'What you decided; needed at a checkpoint' } },
    ['card'],
  ),
  tool(
    'send_back',
    'Sends a card in Needs review back to its agent with your comment.',
    { card: CARD, comment: TEXT },
    ['card', 'comment'],
  ),
  tool(
    'answer_questions',
    'Answers the questions the card’s agent asked, one answer for each, in order.',
    { card: CARD, answers: { type: 'array', items: TEXT } },
    ['card', 'answers'],
  ),
  tool('ask_to_fix', 'Asks the agent of a failed task to fix what it left out.', { card: CARD }, ['card']),
  tool(
    'stop_at_checkpoint',
    'Stops a card at its checkpoint: its work so far is kept and the rest of its chain cancelled.',
    { card: CARD, note: TEXT },
    ['card', 'note'],
  ),
];

function tool(
  name: string,
  description: string,
  properties: Record<string, object>,
  required?: string[],
): ToolDefinition {
  return { name, description, inputSchema: { type: 'object', properties, ...(required ? { required } : {}) } };
}

type Handler = (api: BoardApi, args: Args) => Promise<string>;

const HANDLERS: Record<string, Handler> = {
  list_cards: async (api) => describeTiles(await api.get<CardTileView[]>('/cards')),
  needs_you: async (api) => describeNeedsYou(await api.get<CardTileView[]>('/cards')),
  show_card: async (api, args) => describeCard(await api.get<CardDetailView>(`/cards/${await cardId(api, args)}`)),
  list_choices: async (api) => {
    const [projects, templates, agents] = await Promise.all([
      api.get<ProjectView[]>('/projects'),
      api.get<TemplateView[]>('/templates'),
      api.get<AgentView[]>('/agents'),
    ]);
    return describeChoices(projects, templates, agents);
  },
  add_project: async (api, args) => {
    const body = { name: text(args, 'name'), folder: text(args, 'folder'), ...optional(args, 'description') };
    const project = await api.post<ProjectView>('/projects', body);
    return `Added project ${project.name} (${project.folder}). To set it up for the board, make a card with the setup template in it.`;
  },
  create_card: createCard,
  move_to_ready: act('Moved to Ready', 'ready'),
  approve: act('Approved', 'approve', (args) => optional(args, 'note')),
  send_back: act('Sent back', 'reject', (args) => ({ comment: text(args, 'comment') })),
  answer_questions: act('Answered', 'answers', (args) => ({ answers: answers(args) })),
  ask_to_fix: act('Asked to fix', 'fix'),
  stop_at_checkpoint: act('Stopped at the checkpoint', 'stop', (args) => ({ note: text(args, 'note') })),
};

/** Runs a tool against the board; a refusal comes back as an error result with the board's reason. */
export async function callTool(api: BoardApi, name: string, args: Args = {}): Promise<ToolResult> {
  const handler = HANDLERS[name];
  if (!handler) return { text: `There is no tool "${name}"`, isError: true };
  try {
    return { text: await handler(api, args) };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}

/** A tool that posts one card command, with the body the arguments give. */
function act(done: string, command: string, body: (args: Args) => object = () => ({})): Handler {
  return async (api, args) => {
    const sent = body(args);
    const card = await api.post<CardSummaryView>(`/cards/${await cardId(api, args)}/${command}`, sent);
    return describeDone(done, card);
  };
}

async function createCard(api: BoardApi, args: Args): Promise<string> {
  const project = optional(args, 'project')['project'];
  const body = {
    title: text(args, 'title'),
    goal: text(args, 'goal'),
    ...optional(args, 'template'),
    ...optional(args, 'agent'),
    ...(args['tasks'] === undefined ? {} : { tasks: args['tasks'] }),
    ...(args['general'] === true ? { work: 'general' } : {}),
    ...(project === undefined ? {} : { projectId: await projectId(api, project) }),
  };
  const made = await api.post<CardSummaryView>('/cards', body);
  if (args['ready'] !== true) return describeDone('Made', made);
  // The project's Backlog setting may have moved the card to Ready, and started it, as it was made.
  const ready = made.column === 'backlog' ? await api.post<CardSummaryView>(`/cards/${made.id}/ready`) : made;
  return describeDone('Made and moved to Ready', ready);
}

/** The card's full id, from its id or the start of one; refused when no card or more than one has it. */
async function cardId(api: BoardApi, args: Args): Promise<string> {
  const ref = text(args, 'card');
  const tiles = await api.get<CardTileView[]>('/cards');
  const matches = tiles.filter((t) => t.id.startsWith(ref));
  if (matches.length === 1 && matches[0]) return matches[0].id;
  if (matches.length === 0) return refuse(`No card on the board has an id starting with "${ref}"`);
  return refuse(`More than one card starts with "${ref}": ${matches.map((t) => shortId(t.id)).join(', ')}`);
}

/** A project's id, from its id or its name, case ignored. */
async function projectId(api: BoardApi, ref: string): Promise<string> {
  const projects = await api.get<ProjectView[]>('/projects');
  const found = projects.find((p) => p.id === ref || p.name.toLowerCase() === ref.toLowerCase());
  return found ? found.id : refuse(`There is no project "${ref}": list_choices shows them`);
}

function text(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim() === '') return refuse(`${key} is needed`);
  return value;
}

function optional(args: Args, key: string): Record<string, string> {
  const value = args[key];
  return typeof value === 'string' && value.trim() !== '' ? { [key]: value } : {};
}

function answers(args: Args): string[] {
  const value = args['answers'];
  if (!Array.isArray(value) || value.length === 0 || value.some((a) => typeof a !== 'string')) {
    return refuse('answers must be a list of text, one for each question');
  }
  return value as string[];
}

function refuse(message: string): never {
  throw new Error(message);
}
