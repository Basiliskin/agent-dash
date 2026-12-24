/** The folders of files a project ticks on the Projects page. */
export type PickFolder = 'toolchains' | 'services';

/** One file in such a folder, as the server lists it. */
export interface PickFile {
  readonly name: string;
  readonly description?: string;
  /** Why the file cannot be used. */
  readonly problem?: string;
}

/** One line of a project's "Toolchains" or "Services" picker. */
export interface FileRow {
  readonly name: string;
  /** `file`: a file in the folder. `gone`: ticked, but its file is no longer there. */
  readonly kind: 'file' | 'gone';
  readonly on: boolean;
  /** What else to say: what the file is for, why it cannot be used, or that it is gone. */
  readonly note?: string;
  /** The note says why the file cannot be used. */
  readonly broken?: true;
}

/** Every file in the folder for one project, then each ticked name whose file is gone, which the next save drops. */
export function fileRows(folder: PickFolder, files: readonly PickFile[], on: readonly string[]): FileRow[] {
  const rows = files.map((f): FileRow => {
    const note = f.problem ?? f.description;
    const extra = { ...(note ? { note } : {}), ...(f.problem ? { broken: true as const } : {}) };
    return { name: f.name, kind: 'file', on: on.includes(f.name), ...extra };
  });
  const gone = on
    .filter((name) => !files.some((f) => f.name === name))
    .map((name): FileRow => ({ name, kind: 'gone', on: true, note: `no longer in ${folder}/` }));
  return [...rows, ...gone];
}

/** The names to save from the picker: the files ticked, without any that is gone. */
export function namesToSave(rows: readonly FileRow[]): string[] {
  return rows.filter((r) => r.kind === 'file' && r.on).map((r) => r.name);
}

/** The picker's rows with one file ticked or cleared. */
export function tickFile(rows: readonly FileRow[], name: string, on: boolean): FileRow[] {
  return rows.map((r) => (r.kind === 'file' && r.name === name ? { ...r, on } : r));
}
