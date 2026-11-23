/** Chain templates as the user makes them in the New card dialog. Types only. */

import type { AgentName, CheckpointThen, EventId, IsoTimestamp } from './base.js';

/** The user made `templates/<name>.json` from a chain composed in the New card dialog. */
export interface TemplateSaved {
  id: EventId;
  type: 'template.saved';
  at: IsoTimestamp;
  /** The file's name, without `.json`. */
  name: string;
  actor: { kind: 'user' };
  summary: string;
  /** The chain in order, as a `ChainStep` each. */
  tasks: { agent: AgentName; title: string; checkpoint?: CheckpointThen }[];
}

export type TemplateEvent = TemplateSaved;
