import type { SkippedToolServer, ToolServerView } from '@agent-board/events';

/** One line of a project's "Tool servers" picker. */
export interface ToolServerRow {
  readonly name: string;
  /** `always`: board-wide, every card gets it. `tick`: per-project, on when ticked. `gone`: ticked, but no longer a per-project file. */
  readonly kind: 'always' | 'tick' | 'gone';
  readonly ticked: boolean;
  /** What else to say: that it is remote, why it cannot be used, or that its file is gone. */
  readonly note?: string;
  /** The note says why the server cannot be used. */
  readonly broken?: true;
}

/**
 * Every server in `tools/` for one project: board-wide ones "always on", per-project ones with a tick box, then each
 * ticked name whose file is gone or is no longer per-project, which the next save drops.
 */
export function toolServerRows(servers: readonly ToolServerView[], ticked: readonly string[]): ToolServerRow[] {
  const rows = servers.map((s): ToolServerRow => {
    const note = s.problem ?? (s.remote ? 'remote' : undefined);
    const kind = s.perProject ? 'tick' : 'always';
    const extra = { ...(note ? { note } : {}), ...(s.problem ? { broken: true as const } : {}) };
    return { name: s.name, kind, ticked: s.perProject && ticked.includes(s.name), ...extra };
  });
  const gone = ticked
    .filter((name) => !servers.some((s) => s.perProject && s.name === name))
    .map((name): ToolServerRow => ({ name, kind: 'gone', ticked: true, note: 'no longer in tools/' }));
  return [...rows, ...gone];
}

/** The names to save from the picker: the ticked per-project servers, without any whose file is gone. */
export function ticksToSave(rows: readonly ToolServerRow[]): string[] {
  return rows.filter((r) => r.kind === 'tick' && r.ticked).map((r) => r.name);
}

/** The picker's rows with one per-project server ticked on or off. */
export function tickRow(rows: readonly ToolServerRow[], name: string, on: boolean): ToolServerRow[] {
  return rows.map((r) => (r.kind === 'tick' && r.name === name ? { ...r, ticked: on } : r));
}

/** A server a task's session did not get, as the card shows it: "postgres: not on for this project". */
export function skippedServerLine(skipped: SkippedToolServer): string {
  return `${skipped.name}: ${skipped.reason}`;
}
