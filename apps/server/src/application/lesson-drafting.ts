import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { LessonDraft } from '@agent-board/events';
import type { Lesson } from '../domain/card.js';
import { buildLessonPrompt, lessonDrafted, readLessonDraft } from '../domain/lesson.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, CardStore } from './ports.js';
import { LessonDrafter } from './sessions/ports.js';

/**
 * Drafts lessons: a one-turn session reads the rejection comment and the agent's role.md and proposes a new
 * role.md, or no change. It runs at once, outside the slots, and its cost stays on the lesson. Lessons still
 * drafting when the server starts are drafted again.
 */
@Injectable()
export class LessonDrafting implements OnApplicationBootstrap {
  constructor(
    private readonly cards: CardAccess,
    private readonly store: CardStore,
    private readonly agents: AgentCatalog,
    private readonly drafter: LessonDrafter,
  ) {}

  onApplicationBootstrap(): void {
    for (const lesson of this.store.lessons()) if (lesson.status === 'drafting') void this.draft(lesson);
  }

  /** Drafts the lesson and records the answer, or why there is none. Never rejects. */
  async draft(lesson: Lesson): Promise<void> {
    const draft = await this.write(lesson).catch((error: unknown): LessonDraft => ({
      kind: 'failed',
      message: messageOf(error),
    }));
    this.cards.save(lessonDrafted(this.cards.load(lesson.cardId), lesson, draft, this.cards.context()));
  }

  private async write(lesson: Lesson): Promise<LessonDraft> {
    const { role } = await this.agents.profile(lesson.agent);
    const { goal } = this.cards.load(lesson.cardId);
    const { agent, comment, handoffNote } = lesson;
    const prompt = buildLessonPrompt({
      agent,
      role,
      goal,
      comment,
      ...(handoffNote === undefined ? {} : { handoffNote }),
    });
    const answer = await this.drafter.draft(prompt);
    return { ...readLessonDraft(answer.text, role), costUsd: answer.costUsd };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
