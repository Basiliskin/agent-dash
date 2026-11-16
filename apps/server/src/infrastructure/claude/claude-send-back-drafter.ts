import { SendBackDrafter, type DraftAnswer } from '../../application/sessions/ports.js';
import { ClaudeLessonDrafter, type ClaudeLessonDrafterOptions } from './claude-lesson-drafter.js';

/**
 * Writes a failed task's send-back comment in one turn of `claude`, the way a lesson is drafted: no tools, none of
 * the user's settings or connected tools, no saved session, in the empty folder `<dataDir>/send-back-drafts`.
 */
export class ClaudeSendBackDrafter extends SendBackDrafter {
  private readonly session: ClaudeLessonDrafter;

  constructor(options: Omit<ClaudeLessonDrafterOptions, 'folder'>) {
    super();
    this.session = new ClaudeLessonDrafter({ ...options, folder: 'send-back-drafts' });
  }

  draft(prompt: string): Promise<DraftAnswer> {
    return this.session.draft(prompt);
  }
}
