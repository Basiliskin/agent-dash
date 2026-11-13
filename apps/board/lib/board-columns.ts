import type { CardColumn } from '@agent-board/events';

interface BoardColumn {
  readonly id: CardColumn;
  readonly label: string;
}

/** The board's columns, left to right. */
export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'ready', label: 'Ready' },
  { id: 'running', label: 'Running' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'done', label: 'Done' },
];

/** The label shown for a column. */
export function columnLabel(id: CardColumn): string {
  const column = BOARD_COLUMNS.find((c) => c.id === id);
  if (!column) throw new Error(`Unknown card column: ${id}`);
  return column.label;
}
