import { RoutineWriterSession } from '../../application/routines/ports.js';
import type { DraftAnswer } from '../../application/sessions/ports.js';
import { ClaudeLessonDrafter, type ClaudeLessonDrafterOptions } from './claude-lesson-drafter.js';

/** One turn of the routine writer: a session like a lesson draft's, with no tools, and not saved. */
export class ClaudeRoutineWriter extends RoutineWriterSession {
  /** `model` is the one used when the agent names none. */
  constructor(private readonly options: Omit<ClaudeLessonDrafterOptions, 'folder'>) {
    super();
  }

  answer(prompt: string, model = this.options.model): Promise<DraftAnswer> {
    return new ClaudeLessonDrafter({ ...this.options, model, folder: 'routine-writer' }).draft(prompt);
  }
}
