import type {
  AgentLimitValues,
  AgentName,
  DefaultLimitValues,
  LimitsInForceView,
  LimitsSaved,
  LimitsView,
  LimitValueView,
} from '@agent-board/events';
import { USER, type EventContext } from './card.js';
import { DomainError } from './domain-error.js';

/** The limits the server applies where the user set no default: its own configuration. No task cost limit. */
export interface ServerLimits {
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  readonly cardCostUsd: number;
}

/** What the user saved on the Settings page: the default limits, and each agent's own. */
export interface SavedLimits {
  readonly defaults: DefaultLimitValues;
  readonly agents: Readonly<Record<AgentName, AgentLimitValues>>;
}

/** The limits an agent's agent.json may set. */
export type FileLimits = Pick<AgentLimitValues, 'maxTurns' | 'timeLimitMinutes'>;

/** The new limits of one scope, the default limits when `agent` is absent, and the event that records the change. */
export interface LimitsChange {
  readonly agent?: AgentName;
  readonly values: DefaultLimitValues;
  readonly event: LimitsSaved;
}

/** Nothing saved yet: every limit follows the agents' files and the server. */
export const NOTHING_SAVED: SavedLimits = { defaults: {}, agents: {} };

const AGENT_KEYS = ['maxTurns', 'timeLimitMinutes', 'taskCostUsd'] as const;
const DEFAULT_KEYS = [...AGENT_KEYS, 'cardCostUsd'] as const;

/** A limit that always has a value. */
type KnownLimit = LimitValueView & { readonly value: number };

/** The limits an agent's tasks run with: turns and time always set, task cost only when some scope sets it. */
export interface AgentLimitsInForce extends LimitsInForceView {
  readonly maxTurns: KnownLimit;
  readonly timeLimitMinutes: KnownLimit;
}

/** The default limits in force, with the card budget. */
export interface DefaultsInForce extends AgentLimitsInForce {
  readonly cardCostUsd: KnownLimit;
}

/** What applies where an agent sets nothing of its own, and the budget of every card whose limit was not raised. */
export function defaultsInForce(server: ServerLimits, saved: SavedLimits): DefaultsInForce {
  const { defaults } = saved;
  const known = (value: number | undefined, fallback: number): KnownLimit =>
    value === undefined ? { value: fallback, source: 'server' } : { value, source: 'default' };
  return {
    maxTurns: known(defaults.maxTurns, server.maxTurns),
    timeLimitMinutes: known(defaults.timeLimitMinutes, server.timeLimitMinutes),
    taskCostUsd:
      defaults.taskCostUsd === undefined ? { source: 'server' } : { value: defaults.taskCostUsd, source: 'default' },
    cardCostUsd: known(defaults.cardCostUsd, server.cardCostUsd),
  };
}

/**
 * The limits one agent's tasks run with: what the user set for the agent, else its agent.json (turns and time only),
 * else the defaults.
 */
export function agentInForce(
  server: ServerLimits,
  saved: SavedLimits,
  agent: AgentName,
  file: FileLimits,
): AgentLimitsInForce {
  const defaults = defaultsInForce(server, saved);
  const own = saved.agents[agent] ?? {};
  const known = (key: 'maxTurns' | 'timeLimitMinutes'): KnownLimit => {
    const set = own[key] ?? file[key];
    if (set === undefined) return defaults[key];
    return { value: set, source: own[key] === undefined ? 'file' : 'agent' };
  };
  const task = own.taskCostUsd;
  return {
    maxTurns: known('maxTurns'),
    timeLimitMinutes: known('timeLimitMinutes'),
    taskCostUsd: task === undefined ? defaults.taskCostUsd : { value: task, source: 'agent' },
  };
}

/** The Settings page: the defaults, then each agent with its file's limits. */
export function limitsView(
  server: ServerLimits,
  saved: SavedLimits,
  files: readonly { name: AgentName; limits: FileLimits }[],
): LimitsView {
  return {
    defaults: { set: saved.defaults, inForce: defaultsInForce(server, saved) },
    agents: files.map(({ name, limits }) => ({
      name,
      set: saved.agents[name] ?? {},
      inForce: agentInForce(server, saved, name, limits),
    })),
  };
}

/** The user sets the default limits: every key given replaces the saved one, and a key left out follows the server. */
export function saveDefaultLimits(saved: SavedLimits, values: DefaultLimitValues, ctx: EventContext): LimitsChange {
  const to = checked(values, DEFAULT_KEYS);
  return { values: to, event: limitsSaved(saved.defaults, to, ctx) };
}

/** The user sets one agent's limits: a key left out follows its agent.json, else the defaults. */
export function saveAgentLimits(
  saved: SavedLimits,
  agent: AgentName,
  values: AgentLimitValues,
  ctx: EventContext,
): LimitsChange {
  const to = checked(values, AGENT_KEYS);
  return { agent, values: to, event: { ...limitsSaved(saved.agents[agent] ?? {}, to, ctx), agent } };
}

function limitsSaved(from: DefaultLimitValues, to: DefaultLimitValues, ctx: EventContext): LimitsSaved {
  return { id: ctx.nextId(), type: 'limits.saved', at: ctx.at, actor: USER, from, to };
}

const LABELS: Record<(typeof DEFAULT_KEYS)[number], string> = {
  maxTurns: 'Turns',
  timeLimitMinutes: 'Minutes',
  taskCostUsd: 'Task cost',
  cardCostUsd: 'Card budget',
};

/** Only the keys the scope has, each a positive number; turns are whole. */
function checked(values: DefaultLimitValues, keys: readonly (typeof DEFAULT_KEYS)[number][]): DefaultLimitValues {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(values) as [string, unknown][]) {
    const known = keys.find((k) => k === key);
    if (known === undefined) throw new DomainError(`${key} is not a limit that can be set here`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new DomainError(`${LABELS[known]} must be a positive number`);
    }
    if (known === 'maxTurns' && !Number.isInteger(value)) throw new DomainError('Turns must be a whole number');
    out[known] = value;
  }
  return out;
}
