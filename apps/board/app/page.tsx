import { Suspense, type ReactElement } from 'react';
import { BoardView } from './board-view';

// The Board reads its filter and open card from the address, which is known only in the browser.
export default function BoardPage(): ReactElement {
  return (
    <Suspense>
      <BoardView />
    </Suspense>
  );
}
