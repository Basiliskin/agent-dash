import type { CardDetailView, WorkFileContentView, WorkFileView } from '@agent-board/events';

/** The file a general-work card's answer goes in. */
export const REPORT_PATH = 'REPORT.md';

/** A file's size in words a person reads: "512 B", "1.5 KB", "2.3 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The folder's report, shown formatted, and every other file, shown in the list. */
export function splitFiles(files: readonly WorkFileView[]): { report?: WorkFileView; others: WorkFileView[] } {
  const report = files.find((f) => f.path === REPORT_PATH);
  return { ...(report ? { report } : {}), others: files.filter((f) => f.path !== REPORT_PATH) };
}

const UNSHOWN: Record<NonNullable<WorkFileContentView['unshown']>, string> = {
  binary: 'Not text: open it from the folder.',
  too_large: 'Larger than 1 MB: open it from the folder.',
};

/** A file's text, or why the board does not show it. */
export function fileBody(content: WorkFileContentView): { text: string } | { note: string } {
  if (content.unshown) return { note: UNSHOWN[content.unshown] };
  return { text: content.text ?? '' };
}

/**
 * Changes whenever the card's tasks move on or its title or goal is edited, so views of the card's folder and
 * history know to load again.
 */
export function cardVersion(card: CardDetailView): string {
  return JSON.stringify([card.column, card.chain.map((s) => s.status), card.title, card.goal]);
}
