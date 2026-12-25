import { Injectable } from '@nestjs/common';
import type { ProjectCheck, ProjectFields, SkippedToolServer } from '@agent-board/events';
import type { Card, SendBackBrief, Task, Workspace } from '../domain/card.js';
import { proposesSettings, settingsChoices, type SettingsChoices } from '../domain/project-setup.js';
import type { CardsKind } from '../domain/ticket-cards.js';
import type { WorkedTask } from '../domain/review.js';
import { buildFreshSendBackNote, buildTaskPrompt } from '../domain/task-prompt.js';
import { Catalogs, ChainPolicy, changesFiles } from './chain-policy.js';
import {
  AttachmentFiles,
  CardStore,
  ProjectStore,
  TaskPorts,
  TaskRunner,
  type AgentProfile,
  type Template,
} from './ports.js';
import { ToolchainCatalog, type InstallStep, type Toolchain } from './toolchain-ports.js';
import { databaseSteps, installSteps, projectToolchains, startHints, toolchainAccess } from './toolchains.js';
import { ServiceCatalog, type Service } from './service-ports.js';
import { projectServices } from './services.js';
import { ToolServerCatalog, usesPort, type ToolServer } from './tool-server-ports.js';
import { TaskSession } from './task-session.js';
import type { ServiceStart } from './work-places.js';
import { agentServers } from './tool-servers.js';

/**
 * The tool servers a session gets, those its agent names that it skips because the card's project has not ticked
 * them on, and the task's own port when one of them is told it.
 */
export interface SessionKit {
  readonly profile: AgentProfile;
  readonly servers: readonly ToolServer[];
  readonly skipped: readonly SkippedToolServer[];
  readonly port?: number;
  /** The templates a card may take, for an agent that proposes cards. */
  readonly templates?: readonly Pick<Template, 'name' | 'summary'>[];
  /**
   * For an agent that proposes findings: that kind, the project's cards not yet Done, which it must not repeat, and
   * whether the project starts findings at once.
   */
  readonly findings?: {
    readonly kind: CardsKind;
    readonly openCards: readonly OpenCard[];
    readonly startAtOnce: boolean;
  };
  /** The toolchains the card's project turned on, when it has any. */
  readonly toolchains?: ProjectToolchains;
  /** For the last task of a card that sets up its project: what it may propose for the project's settings. */
  readonly setup?: SettingsChoices;
  /** The services the card's project ticked, read from their files, when it ticked any. */
  readonly services?: readonly Service[];
}

/** A project's toolchains, read from their files, and whether each task builds in its own folder. */
export interface ProjectToolchains {
  readonly list: readonly Toolchain[];
  readonly buildPerTask: boolean;
}

/** A card an agent proposing findings is told about, so it does not propose the same work again. */
export interface OpenCard {
  readonly title: string;
  readonly goal: string;
}

/** The files a project ticks: its languages' toolchains and its services. */
@Injectable()
export class ProjectCatalogs {
  constructor(
    readonly toolchains: ToolchainCatalog,
    readonly services: ServiceCatalog,
  ) {}
}

/** What every task of a card is told about it beyond the card itself: its project, and where its files are kept. */
@Injectable()
export class CardBackground {
  constructor(
    private readonly projects: ProjectStore,
    private readonly attachments: AttachmentFiles,
    private readonly cards: CardStore,
    private readonly files: ProjectCatalogs,
  ) {}

  /** The other cards in the card's project, or with no project when it has none, that are not Done nor gone. */
  openCards(card: Card): OpenCard[] {
    return this.cards
      .list()
      .filter((c) => c.id !== card.id && c.projectId === card.projectId && c.away === undefined && c.column !== 'done')
      .map((c) => ({ title: c.title, goal: c.goal }));
  }

  /** Whether the card's project starts auditor findings at once, read now. */
  startsFindings(card: Card): boolean {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    return project?.readyAtOnce.includes('finding') === true;
  }

  of(card: Card): { project?: ProjectFields & { check?: ProjectCheck }; attachmentsFolder: string } {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    return { attachmentsFolder: this.attachments.folder(card.id), ...(project ? { project } : {}) };
  }

  /** The per-project tool servers the card's project ticked on, read now; absent for a card with no project. */
  toolServers(card: Card): readonly string[] | undefined {
    return card.projectId === undefined ? undefined : this.projects.get(card.projectId)?.toolServers;
  }

  /**
   * The toolchains the card's project turned on, read from their files now, and its build folder choice; nothing,
   * at once, when it has none. Rejects when one cannot be used.
   */
  toolchains(card: Card): Promise<ProjectToolchains> | undefined {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    if (!project || project.toolchains.length === 0) return undefined;
    const { toolchains, buildPerTask } = project;
    return this.files.toolchains.list().then((files) => ({ list: projectToolchains(files, toolchains), buildPerTask }));
  }

  /**
   * The services the card's project ticked, read from their files now; nothing, at once, when it has none. Rejects
   * when one cannot be used.
   */
  services(card: Card): Promise<Service[]> | undefined {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    if (!project || project.services.length === 0) return undefined;
    return this.files.services.list().then((files) => projectServices(files, project.services));
  }

  /** The name of every toolchain file there is now. */
  async toolchainNames(): Promise<string[]> {
    return (await this.files.toolchains.list()).map((file) => file.name);
  }

  /** The name of every service file there is now. */
  async serviceNames(): Promise<string[]> {
    return (await this.files.services.list()).map((file) => file.name);
  }
}

/**
 * What a task's session is told: its agent's profile with its tool servers and port and, for a new session, the
 * prompt with the card's project.
 */
@Injectable()
export class TaskBriefs {
  constructor(
    private readonly catalogs: Catalogs,
    private readonly background: CardBackground,
    private readonly toolServers: ToolServerCatalog,
    private readonly ports: TaskPorts,
  ) {}

  /**
   * Rejects when a tool server the agent names, or a toolchain or service the card's project turned on, cannot be
   * used, so its task does not start without it. A per-project server the card's project has not ticked on is skipped
   * instead; the ticks, toolchains and services are read each time a session starts.
   */
  async kit(card: Card, task: Task): Promise<SessionKit> {
    const profile = await this.catalogs.agents.profile(task.agent);
    const templates = profile.makesCards === undefined ? {} : { templates: await this.catalogs.templates.list() };
    const findings =
      profile.makesCards === 'findings'
        ? {
            findings: {
              kind: 'findings' as const,
              openCards: this.background.openCards(card),
              startAtOnce: this.background.startsFindings(card),
            },
          }
        : {};
    const chains = this.background.toolchains(card);
    const toolchains = chains === undefined ? {} : { toolchains: await chains };
    // Asked for only after the toolchains: started beside them, its rejection would go unhandled when both are broken.
    const ticked = this.background.services(card);
    const services = ticked === undefined ? {} : { services: await ticked };
    const setup = proposesSettings(card, task) ? { setup: await this.settingsChoices() } : {};
    const extra = { ...templates, ...findings, ...toolchains, ...services, ...setup };
    if (profile.mcp.length === 0) return { profile, servers: [], skipped: [], ...extra };
    const picked = agentServers(profile, await this.toolServers.list(), this.background.toolServers(card));
    if (!picked.servers.some(usesPort)) return { profile, ...picked, ...extra };
    return { profile, ...picked, port: await this.ports.portFor(task.id), ...extra };
  }

  /** What a setup card's last task may propose: every toolchain and service, and every agent that can be a review step. */
  private async settingsChoices(): Promise<SettingsChoices> {
    const [agents, toolchains, services] = await Promise.all([
      this.catalogs.agents.list(),
      this.background.toolchainNames(),
      this.background.serviceNames(),
    ]);
    return settingsChoices(agents, toolchains, services);
  }

  prompt(card: Card, task: Task, kit: SessionKit): string {
    const port = kit.port === undefined ? {} : { port: kit.port };
    const templates = kit.templates === undefined ? {} : { cardTemplates: kit.templates };
    const findings =
      kit.findings === undefined
        ? {}
        : { cardsKind: kit.findings.kind, openCards: kit.findings.openCards, findingsStart: kit.findings.startAtOnce };
    return buildTaskPrompt({
      card,
      task,
      role: kit.profile.role,
      changesFiles: changesFiles(kit.profile),
      reviews: kit.profile.reviews === true,
      ...port,
      ...(kit.toolchains === undefined ? {} : { startHints: startHints(kit.toolchains.list) }),
      ...templates,
      ...findings,
      ...(kit.setup === undefined ? {} : { settingsChoices: kit.setup }),
      ...this.background.of(card),
    });
  }
}

/** The installs the session's toolchains run before it starts. */
function installsOf(kit: SessionKit): InstallStep[] {
  return kit.toolchains === undefined ? [] : installSteps(kit.toolchains.list);
}

/**
 * The services the session's project ticked, with its toolchains' database steps only when one of them makes the task
 * its own database (it has a `create`). A key prefix alone, like Redis's, leaves the repo's own `.env` naming the
 * user's database, and the steps would migrate and seed that.
 */
function servicesOf(kit: SessionKit): ServiceStart | undefined {
  if (kit.services === undefined) return undefined;
  const ownDatabase = kit.services.some((s) => s.create !== undefined);
  return { services: kit.services, steps: ownDatabase ? databaseSteps(kit.toolchains?.list ?? []) : [] };
}

/** What went wrong setting up the worktree, for the agent to tell the user. */
function setupSection(notes: readonly string[]): string {
  return [
    '# Worktree setup',
    '',
    ...notes.map((n) => `- ${n}`),
    '',
    'Say this in the Left part of your handoff note.',
  ].join('\n');
}

/**
 * Sets up a task's worktree and runs its session, or continues a session that already ran.
 * Also launches each task a chain moves on to.
 */
@Injectable()
export class TaskLauncher {
  constructor(
    private readonly policy: ChainPolicy,
    private readonly briefs: TaskBriefs,
    private readonly runner: TaskRunner,
    private readonly session: TaskSession,
  ) {
    session.onTaskStarted((card, task) => {
      void this.launch(card, task);
    });
    session.onFixRequested((card, task, prompt) => {
      void this.resume(card, task, prompt);
    });
  }

  /** Where the task will work, in a new session. Nothing is created until `launch`. */
  plan(card: Card, task: Task): Workspace {
    return this.policy.workspace(card, task);
  }

  /**
   * Creates the worktree and starts the session. A setup failure fails the task, so the card never hangs.
   * The kit is read before setup, so a missing tool server fails the task at once, and again after it, so limits
   * saved while the worktree was set up apply: the runner had no session to retime then. Before the worktree, the
   * task gets its own databases on the project's services; one that fails fails the task, unless the user stopped it
   * meanwhile. `note` follows the prompt.
   * It first waits while the project's shared build folders are cleaned.
   */
  async launch(card: Card, task: WorkedTask, note?: string): Promise<void> {
    try {
      // Only while the project's shared build folder is cleaned: no other start waits a tick for it.
      await this.cleaned(card);
      const first = await this.briefs.kit(card, task);
      const setup = await this.policy.prepare(card, task, installsOf(first), servicesOf(first));
      if (!this.session.isRunning(card.id, task.id)) return;
      const kit = await this.briefs.kit(card, task);
      const prompt = [
        this.briefs.prompt(card, task, kit),
        ...(setup.length === 0 ? [] : [setupSection(setup)]),
        ...(note === undefined ? [] : [note]),
      ].join('\n\n');
      this.start(card, task, kit, { prompt, resume: false });
    } catch (error) {
      // A task the user stopped during setup has already ended: there is nothing left to fail.
      if (!this.session.isRunning(card.id, task.id)) return;
      await this.session.fail(card.id, `Could not start the task: ${String(error)}`);
    }
  }

  /**
   * Starts a fresh session for a task sent back, in the worktree it already has: its first prompt as a new task's,
   * then the send-back's brief with the commits already on its branch. Nothing is set up again.
   */
  async fresh(card: Card, task: WorkedTask, brief: SendBackBrief): Promise<void> {
    try {
      await this.cleaned(card);
      const kit = await this.briefs.kit(card, task);
      const commits = await this.policy.commits(card, task);
      const prompt = [this.briefs.prompt(card, task, kit), buildFreshSendBackNote(brief, commits, card.work.kind)].join(
        '\n\n',
      );
      this.start(card, task, kit, { prompt, resume: false });
    } catch (error) {
      await this.session.fail(card.id, `Could not start the task's fresh session: ${String(error)}`);
    }
  }

  /** Continues the task's own session with `prompt` as the next input, once no build folder of its project is cleaned. */
  async resume(card: Card, task: WorkedTask, prompt: string): Promise<void> {
    try {
      await this.cleaned(card);
      this.start(card, task, await this.briefs.kit(card, task), { prompt, resume: true });
    } catch (error) {
      await this.session.fail(card.id, `Could not resume the task: ${String(error)}`);
    }
  }

  /** Resolves once no shared build folder of the card's project is being cleaned; at once when none is. */
  private async cleaned(card: Card): Promise<void> {
    const cleaning = this.policy.buildFolderOpen(card);
    if (cleaning) await cleaning;
  }

  /** Stops the task's session, if it has one running, and resolves once it has exited. */
  stop(taskId: string): Promise<boolean> {
    return this.runner.stop(taskId);
  }

  /** Calls `listener` each time a task finishes or fails, so waiting cards can take its slot. */
  whenTaskSettles(listener: () => void): void {
    this.session.onTaskSettled(listener);
  }

  /** Records the tool servers the session gets and skips, then starts it; a failed record fails the task. */
  private start(card: Card, task: WorkedTask, kit: SessionKit, input: { prompt: string; resume: boolean }): void {
    const { sessionId, worktreePath, ranMs } = task;
    const { prompt, resume } = input;
    const { profile, servers, skipped } = kit;
    if (profile.mcp.length > 0) {
      this.session.pickToolServers(card.id, task.id, { got: servers.map((s) => s.name), skipped });
    }
    const used = ranMs === undefined ? {} : { usedMs: ranMs };
    const port = kit.port === undefined ? {} : { port: kit.port };
    const toolchain =
      kit.toolchains === undefined
        ? {}
        : { toolchain: toolchainAccess(kit.toolchains.list, kit.toolchains.buildPerTask, worktreePath) };
    this.runner.start(
      {
        cardId: card.id,
        taskId: task.id,
        profile,
        sessionId,
        worktreePath,
        work: card.work.kind,
        prompt,
        resume,
        ...used,
        ...(servers.length === 0 ? {} : { servers }),
        ...port,
        ...toolchain,
      },
      this.session.listener(card.id, task.id, profile.maxTurns),
    );
  }
}
