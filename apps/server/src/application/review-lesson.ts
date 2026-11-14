import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { LessonView } from '@agent-board/events';
import { acceptLesson, discardLesson, redraftLesson } from '../domain/lesson.js';
import { CardAccess } from './card-access.js';
import { LessonDrafting } from './lesson-drafting.js';
import { toLessonView } from './lesson-queries.js';
import { AgentInstructions } from './ports.js';

/** The user accepts a proposed lesson: the agent's role.md is rewritten, if it still reads as when drafted. */
export class AcceptLessonCommand {
  constructor(readonly lessonId: string) {}
}

@CommandHandler(AcceptLessonCommand)
export class AcceptLessonHandler implements ICommandHandler<AcceptLessonCommand, LessonView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly instructions: AgentInstructions,
  ) {}

  /** Writes the file first: if writing fails, the lesson stays proposed and nothing is recorded. */
  async execute(command: AcceptLessonCommand): Promise<LessonView> {
    const lesson = await Promise.resolve(command.lessonId).then((id) => this.cards.lesson(id));
    const current = await this.instructions.read(lesson.agent);
    const accepted = acceptLesson(this.cards.load(lesson.cardId), lesson, current, this.cards.context());
    await this.instructions.write(lesson.agent, accepted.role);
    return toLessonView(accepted.lesson, this.cards.save(accepted).title);
  }
}

/** The user discards a proposed lesson, or dismisses "no change" or a failed draft. */
export class DiscardLessonCommand {
  constructor(readonly lessonId: string) {}
}

@CommandHandler(DiscardLessonCommand)
export class DiscardLessonHandler implements ICommandHandler<DiscardLessonCommand, LessonView> {
  constructor(private readonly cards: CardAccess) {}

  execute(command: DiscardLessonCommand): Promise<LessonView> {
    return Promise.resolve(command.lessonId).then((id) => {
      const lesson = this.cards.lesson(id);
      const discarded = discardLesson(this.cards.load(lesson.cardId), lesson, this.cards.context());
      return toLessonView(discarded.lesson, this.cards.save(discarded).title);
    });
  }
}

/** The user asks for a lesson to be drafted again, against the agent's current role.md. */
export class RedraftLessonCommand {
  constructor(readonly lessonId: string) {}
}

@CommandHandler(RedraftLessonCommand)
export class RedraftLessonHandler implements ICommandHandler<RedraftLessonCommand, LessonView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly drafting: LessonDrafting,
  ) {}

  execute(command: RedraftLessonCommand): Promise<LessonView> {
    return Promise.resolve(command.lessonId).then((id) => {
      const before = this.cards.lesson(id);
      const redraft = redraftLesson(this.cards.load(before.cardId), before, this.cards.context());
      const card = this.cards.save(redraft);
      void this.drafting.draft(redraft.lesson);
      return toLessonView(redraft.lesson, card.title);
    });
  }
}
