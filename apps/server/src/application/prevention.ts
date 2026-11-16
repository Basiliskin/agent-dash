import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { CardId, TaskId } from '@agent-board/events';
import type { Card, FailureAnalysis } from '../domain/card.js';
import { readAnalysis } from '../domain/prevention-answer.js';
import { buildAnalysisPrompt, type FailedAgent } from '../domain/prevention-prompt.js';
import {
  analysisFailed,
  planPrevention,
  PREVENTION_TEMPLATE,
  requestAnalysis,
  shouldAnalyse,
} from '../domain/prevention.js';
import { CardAccess } from './card-access.js';
import { ChainPicker } from './new-cards.js';
import { FailureAnalyser, MainCheckout, type Checkout } from './sessions/ports.js';
import { AgentCatalog, ProjectStore, SessionLog } from './ports.js';
import { ToolServerCatalog, type ToolServer } from './tool-server-ports.js';

/** The checkout of main and the read-only session that analyses a failure in it. */
@Injectable()
export class AnalysisSession {
  constructor(
    readonly checkout: MainCheckout,
    readonly analyser: FailureAnalyser,
  ) {}
}

/** What a failure analysis is given: the failed session, the agent as it ran, every card; and the chain cards take. */
@Injectable()
export class FailureEvidence {
  constructor(
    private readonly log: SessionLog,
    private readonly agents: AgentCatalog,
    private readonly servers: ToolServerCatalog,
    private readonly chains: ChainPicker,
  ) {}

  /** The prompt, and the ids of the failed session's lines its evidence may name. */
  async prompt(
    card: Card,
    analysis: FailureAnalysis,
    context: { cards: readonly Card[]; checkout: Checkout },
  ): Promise<{ prompt: string; lineIds: Set<string> }> {
    const lines = this.log.listForCard(card.id).filter((l) => l.taskId === analysis.taskId);
    const prompt = buildAnalysisPrompt({
      failed: card,
      taskTitle: card.tasks.find((t) => t.id === analysis.taskId)?.title ?? '',
      failure: analysis.failure,
      lines,
      agent: await this.failedAgent(analysis.agent),
      cards: context.cards,
      base: context.checkout.base,
      commit: context.checkout.commit,
    });
    return { prompt, lineIds: new Set(lines.map((l) => l.id)) };
  }

  /** The build template's chain, which every prevention card takes. */
  tasks(title: string): ReturnType<ChainPicker['tasks']> {
    return this.chains.tasks(title, { template: PREVENTION_TEMPLATE, agent: undefined });
  }

  /** The agent as its failed task ran: its settings, role.md and tool server files, without secrets. */
  private async failedAgent(name: string): Promise<FailedAgent> {
    const { role, tools, model, mcp, maxTurns, timeLimitMinutes, taskCostUsd } = await this.agents.profile(name);
    const files = (await this.servers.list()).filter((f) => mcp.includes(f.name));
    return {
      name,
      role,
      settings: JSON.stringify({ tools, model, mcp, maxTurns, timeLimitMinutes, taskCostUsd }, null, 2),
      servers: files.map((f) => ({
        name: f.name,
        file: JSON.stringify('server' in f ? withoutSecrets(f.server) : { problem: f.problem }, null, 2),
      })),
    };
  }
}

/** A tool server's file as the analysis sees it: its env variable and header names, never their values. */
function withoutSecrets(server: ToolServer): object {
  const { tools, perProject } = server;
  return server.kind === 'local'
    ? { command: server.command, args: server.args, tools, env: Object.keys(server.env), perProject }
    : { type: server.type, url: server.url, tools, headers: Object.keys(server.headers), perProject };
}

/**
 * Prevention: when a task fails on its limits or a crash, one read-only session reads the failed session against a
 * fresh checkout of the project's main and proposes cards that would stop it happening again. The server makes them in
 * Backlog. Analyses run one at a time, outside the slots, their cost kept on the failed card; one still analysing when
 * the server starts runs again.
 */
@Injectable()
export class Prevention implements OnApplicationBootstrap {
  private queue: Promise<void> = Promise.resolve();
  private readonly queued = new Set<string>();

  constructor(
    private readonly cards: CardAccess,
    private readonly evidence: FailureEvidence,
    private readonly session: AnalysisSession,
    private readonly projects: ProjectStore,
  ) {
    cards.onTaskFailed((cardId, taskId) => void this.request(cardId, taskId));
  }

  onApplicationBootstrap(): void {
    for (const analysis of this.cards.analyses()) if (analysis.status === 'analysing') void this.enqueue(analysis);
  }

  /** Asks for the failed task's analysis if it gets one. Resolves once it has run; never rejects. */
  request(cardId: CardId, taskId: TaskId): Promise<void> {
    const card = this.cards.load(cardId);
    const task = card.tasks.find((t) => t.id === taskId);
    const analyses = this.cards.analyses();
    if (!task || !shouldAnalyse(card, task, analyses)) return Promise.resolve();
    const { analysis, ...change } = requestAnalysis(card, task, analyses, this.cards.context());
    this.cards.save(change);
    return this.enqueue(analysis);
  }

  private enqueue(analysis: FailureAnalysis): Promise<void> {
    if (this.queued.has(analysis.id)) return this.queue;
    this.queued.add(analysis.id);
    // A failure that could not even be recorded must not stop every analysis after it, nor reject a `void` caller.
    this.queue = this.queue.then(() => this.analyse(analysis)).catch(() => undefined);
    return this.queue;
  }

  /** Runs the analysis and makes its cards, or records why it failed. Never rejects, and never changes the task. */
  private async analyse(analysis: FailureAnalysis): Promise<void> {
    let checkout: Checkout | undefined;
    let costUsd: number | undefined;
    try {
      const card = this.cards.load(analysis.cardId);
      if (card.work.kind !== 'repo') throw new Error('Only repo work has a main to check');
      checkout = await this.session.checkout.open({ repoPath: card.work.repoPath, analysisId: analysis.id });
      const { prompt, lineIds } = await this.evidence.prompt(card, analysis, { cards: this.cards.all(), checkout });
      const reply = await this.session.analyser.analyse({
        analysisId: analysis.id,
        prompt,
        checkoutPath: checkout.path,
      });
      costUsd = reply.costUsd;
      const answer = readAnalysis(reply.text, lineIds);
      const tasks = await this.evidence.tasks(card.title);
      // From here to the save nothing waits, so no other change can slip in between the key check and the cards.
      const { base, commit } = checkout;
      const failed = this.cards.load(card.id);
      const project = failed.projectId === undefined ? undefined : this.projects.get(failed.projectId);
      const plan = { failed, ...(project ? { project } : {}), analysis, answer, cards: this.cards.all(), tasks };
      this.cards.saveAll(planPrevention({ ...plan, costUsd, base, commit }, this.cards.context()));
    } catch (error) {
      const failure = { message: messageOf(error), ...(costUsd === undefined ? {} : { costUsd }) };
      this.cards.save(analysisFailed(this.cards.load(analysis.cardId), analysis, failure, this.cards.context()));
    } finally {
      await checkout?.close().catch(() => undefined);
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
