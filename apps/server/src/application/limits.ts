import { Injectable } from '@nestjs/common';
import type { LimitsView } from '@agent-board/events';
import {
  agentInForce,
  defaultsInForce,
  limitsView,
  type LimitsChange,
  type SavedLimits,
  type ServerLimits,
} from '../domain/limits.js';
import { AgentCatalog, AgentFiles, LimitStore, type AgentFile, type AgentProfile } from './ports.js';

/** The server's own limits, from its configuration: what applies where the user set no default. */
export class LimitDefaults implements ServerLimits {
  constructor(
    readonly maxTurns: number,
    readonly timeLimitMinutes: number,
    readonly cardCostUsd: number,
  ) {}
}

/** The limits in force now, read on every call, so a change the user saves applies at once. */
@Injectable()
export class Limits {
  constructor(
    private readonly store: LimitStore,
    private readonly server: LimitDefaults,
  ) {}

  /** What the user saved. */
  saved(): SavedLimits {
    return this.store.saved();
  }

  /** Writes the change and its event together. */
  save(change: LimitsChange): void {
    this.store.save(change);
  }

  /** The budget of a card whose own limit the user has not raised. */
  cardCostUsd(): number {
    return defaultsInForce(this.server, this.store.saved()).cardCostUsd.value;
  }

  /** The agent with the limits its tasks run with now. */
  profile(file: AgentFile): AgentProfile {
    const { limits, ...rest } = file;
    const inForce = agentInForce(this.server, this.store.saved(), file.name, limits);
    const taskCostUsd = inForce.taskCostUsd.value;
    return {
      ...rest,
      maxTurns: inForce.maxTurns.value,
      timeLimitMinutes: inForce.timeLimitMinutes.value,
      ...(taskCostUsd === undefined ? {} : { taskCostUsd }),
    };
  }

  /** The Settings page for these agents. */
  view(files: readonly AgentFile[]): LimitsView {
    return limitsView(this.server, this.store.saved(), files);
  }
}

/** The agents as their tasks run them: each agent's folder with the limits in force now. */
@Injectable()
export class LimitedAgentCatalog extends AgentCatalog {
  constructor(
    private readonly files: AgentFiles,
    private readonly limits: Limits,
  ) {
    super();
  }

  async list(): Promise<AgentProfile[]> {
    return (await this.files.list()).map((file) => this.limits.profile(file));
  }

  async profile(agent: string): Promise<AgentProfile> {
    return this.limits.profile(await this.files.file(agent));
  }
}
