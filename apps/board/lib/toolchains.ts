import type { ToolchainView } from '@agent-board/events';

/** One line of a project's "Toolchains" picker. */
export interface ToolchainRow {
  readonly name: string;
  /** `file`: a file in `toolchains/`. `gone`: turned on, but its file is no longer there. */
  readonly kind: 'file' | 'gone';
  readonly on: boolean;
  /** What else to say: what the toolchain is for, why it cannot be used, or that its file is gone. */
  readonly note?: string;
  /** The note says why the toolchain cannot be used. */
  readonly broken?: true;
}

/** Every file in `toolchains/` for one project, then each name it turned on whose file is gone, which the next save drops. */
export function toolchainRows(files: readonly ToolchainView[], on: readonly string[]): ToolchainRow[] {
  const rows = files.map((f): ToolchainRow => {
    const note = f.problem ?? f.description;
    const extra = { ...(note ? { note } : {}), ...(f.problem ? { broken: true as const } : {}) };
    return { name: f.name, kind: 'file', on: on.includes(f.name), ...extra };
  });
  const gone = on
    .filter((name) => !files.some((f) => f.name === name))
    .map((name): ToolchainRow => ({ name, kind: 'gone', on: true, note: 'no longer in toolchains/' }));
  return [...rows, ...gone];
}

/** The names to save from the picker: the toolchains turned on, without any whose file is gone. */
export function toolchainsToSave(rows: readonly ToolchainRow[]): string[] {
  return rows.filter((r) => r.kind === 'file' && r.on).map((r) => r.name);
}

/** The picker's rows with one toolchain turned on or off. */
export function turnToolchain(rows: readonly ToolchainRow[], name: string, on: boolean): ToolchainRow[] {
  return rows.map((r) => (r.kind === 'file' && r.name === name ? { ...r, on } : r));
}
