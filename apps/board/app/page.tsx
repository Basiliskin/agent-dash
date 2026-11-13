import type { ReactElement } from 'react';
import { BOARD_COLUMNS } from '../lib/board-columns';

export default function BoardPage(): ReactElement {
  return (
    <main className="board">
      {BOARD_COLUMNS.map((column) => (
        <section key={column.id} className="column" aria-label={column.label}>
          <h2>{column.label}</h2>
        </section>
      ))}
    </main>
  );
}
