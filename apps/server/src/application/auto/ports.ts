// Ports Auto needs from the outside world: where its Settings switch is kept, and a timer for its Undo wait.
import type { AutoSettingSaved } from '@agent-board/events';

/** The Auto switch on the Settings page. On until the user turns it off. */
export abstract class AutoSettingStore {
  abstract on(): boolean;
  /** Writes the switch and appends its event, in one transaction. */
  abstract save(event: AutoSettingSaved): void;
}

/** Runs a callback later. */
export abstract class Timers {
  /** Calls `run` after `ms`; the function returned cancels it if it has not run yet. */
  abstract after(ms: number, run: () => void): () => void;
}
