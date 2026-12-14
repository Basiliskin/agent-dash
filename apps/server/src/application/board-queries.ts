import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { AgentRunView, AgentView, CapacityView, FleetView, TemplateView } from '@agent-board/events';
import { agentRecord, agentRuns } from './agent-record.js';
import { AgentCatalog, CardStore, SessionLog, TemplateCatalog, type AgentProfile } from './ports.js';
import { ToolServerCatalog, type ToolServerFile } from './tool-server-ports.js';
import { TaskScheduler } from './task-scheduler.js';
import { TaskWatch } from './task-watch.js';
import { agentServerStatus } from './tool-servers.js';

const WEB_TOOLS = ['WebFetch', 'WebSearch'];

/** Every agent, as the board shows them. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetAgentsQuery {}

@QueryHandler(GetAgentsQuery)
export class GetAgentsHandler implements IQueryHandler<GetAgentsQuery, AgentView[]> {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly store: CardStore,
    private readonly log: SessionLog,
    private readonly toolServers: ToolServerCatalog,
  ) {}

  async execute(): Promise<AgentView[]> {
    const histories = this.store
      .list()
      .map((card) => ({ card, events: this.store.history(card.id), results: this.log.resultsForCard(card.id) }));
    const [profiles, servers] = await Promise.all([this.agents.list(), this.toolServers.list()]);
    return profiles.map((profile) => toAgentView(profile, agentRuns(profile.name, histories), servers));
  }
}

/** Every chain template, as the board offers them for new cards. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetTemplatesQuery {}

@QueryHandler(GetTemplatesQuery)
export class GetTemplatesHandler implements IQueryHandler<GetTemplatesQuery, TemplateView[]> {
  constructor(private readonly templates: TemplateCatalog) {}

  async execute(): Promise<TemplateView[]> {
    return (await this.templates.list()).map((t) => ({
      name: t.name,
      summary: t.summary,
      tasks: t.tasks.map((task) => ({ ...task })),
    }));
  }
}

/** How many tasks run, how many may, and whether plan usage holds new starts. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetCapacityQuery {}

@QueryHandler(GetCapacityQuery)
export class GetCapacityHandler implements IQueryHandler<GetCapacityQuery, CapacityView> {
  constructor(private readonly scheduler: TaskScheduler) {}

  execute(): Promise<CapacityView> {
    return Promise.resolve(this.scheduler.capacity());
  }
}

/** Every running and paused task, with how full the board is: the Fleet page. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetFleetQuery {}

@QueryHandler(GetFleetQuery)
export class GetFleetHandler implements IQueryHandler<GetFleetQuery, FleetView> {
  constructor(
    private readonly watch: TaskWatch,
    private readonly scheduler: TaskScheduler,
    private readonly agents: AgentCatalog,
  ) {}

  async execute(): Promise<FleetView> {
    const profiles = await this.agents.list();
    const tasks = this.watch.fleet().map((task) => {
      const profile = profiles.find((p) => p.name === task.agent);
      return profile ? { ...task, timeLimitMinutes: profile.timeLimitMinutes, maxTurns: profile.maxTurns } : task;
    });
    return {
      capacity: this.scheduler.capacity(),
      tasks,
      queue: this.scheduler.queue(),
    };
  }
}

/** An agent as the board shows it: its profile, its whole role, and its record over the runs given, newest first. */
export function toAgentView(
  profile: AgentProfile,
  runs: readonly AgentRunView[] = [],
  servers: readonly ToolServerFile[] = [],
): AgentView {
  return {
    name: profile.name,
    summary: profile.role.split('\n').find((line) => line.trim() !== '') ?? '',
    role: profile.role,
    ...agentRecord(runs),
    tools: [...profile.tools],
    web: profile.tools.some((tool) => WEB_TOOLS.includes(tool)),
    ...(profile.model === undefined ? {} : { model: profile.model }),
    maxTurns: profile.maxTurns,
    timeLimitMinutes: profile.timeLimitMinutes,
    ...(profile.taskCostUsd === undefined ? {} : { taskCostUsd: profile.taskCostUsd }),
    servers: agentServerStatus(profile, servers),
    ...(profile.skills === undefined ? {} : { skills: [...profile.skills.names] }),
    ...(profile.checkpoint === undefined ? {} : { checkpoint: profile.checkpoint }),
    ...(profile.reviews === true ? { reviews: true } : {}),
  };
}
