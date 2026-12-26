import { RoutineWriterSession } from '../../application/routines/ports.js';
import type { DraftAnswer } from '../../application/sessions/ports.js';
import type { SecretVariables } from '../secret-variables.js';
import { ClaudeLessonDrafter, type ClaudeLessonDrafterOptions } from './claude-lesson-drafter.js';

export interface ClaudeRoutineWriterOptions extends Omit<ClaudeLessonDrafterOptions, 'folder'> {
  readonly secrets: SecretVariables;
}

/** One turn of the routine writer: a session like a lesson draft's, with no tools, and not saved. */
export class ClaudeRoutineWriter extends RoutineWriterSession {
  /** `model` is the one used when the agent names none. */
  constructor(private readonly options: ClaudeRoutineWriterOptions) {
    super();
  }

  answer(prompt: string, model = this.options.model): Promise<DraftAnswer> {
    return new ClaudeLessonDrafter({ ...this.options, model, folder: 'routine-writer' }).draft(prompt);
  }
}
