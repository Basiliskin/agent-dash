import { Injectable } from '@nestjs/common';
import type { Card } from '../domain/card.js';
import type { ProjectChange } from '../domain/project.js';
import { applySettings, settingsChoices, settingsToApply, type SettingsChoices } from '../domain/project-setup.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog } from './ports.js';
import { Projects } from './projects.js';
import { ToolchainCatalog } from './toolchain-ports.js';

/** A setup card's proposed project settings: checked before its approval publishes anything, saved after it. */
@Injectable()
export class ProjectSetup {
  constructor(
    private readonly projects: Projects,
    private readonly cards: CardAccess,
    private readonly agents: AgentCatalog,
    private readonly toolchains: ToolchainCatalog,
  ) {}

  /** The project changes approving the card makes, not yet saved: none for a card that proposes no settings. */
  async changes(card: Card): Promise<ProjectChange[]> {
    const settings = settingsToApply(card);
    if (settings === undefined || card.projectId === undefined) return [];
    return applySettings(this.projects.get(card.projectId), settings, await this.choices(), this.cards.context());
  }

  /** Saves the changes, each with its event, once the card's approval is saved. */
  save(changes: readonly ProjectChange[]): void {
    for (const change of changes) this.projects.record(change);
  }

  /** What a setup card may set now: every toolchain file, and every agent that can be a review step. */
  async choices(): Promise<SettingsChoices> {
    const [agents, files] = await Promise.all([this.agents.list(), this.toolchains.list()]);
    return settingsChoices(
      agents,
      files.map((file) => file.name),
    );
  }
}
