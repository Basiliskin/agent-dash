'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { CardTileView } from '@agent-board/events';
import { boardHref, type BoardFilter } from '../lib/board';
import { usePhone } from './use-phone';

/**
 * On a phone, the card shown as a full-screen sheet over the Board's list, in place of the panel beside it. The
 * address names it, so the phone's own back gesture closes it as the sheet's back button does. A tap opens it;
 * elsewhere a click only selects.
 */
export function useCardSheet(
  filter: BoardFilter,
  cards: readonly CardTileView[],
  setSelected: (id: string) => void,
): {
  readonly phone: boolean;
  /** The card open as the sheet, only on a phone. */
  readonly card: CardTileView | undefined;
  readonly open: (id: string) => void;
  /** Closes the sheet, back to the list; none while no sheet is open. */
  readonly back: (() => void) | undefined;
} {
  const phone = usePhone();
  const router = useRouter();
  const id = useSearchParams().get('card') ?? undefined;
  // Whether the sheet was opened from this list, so closing it goes back rather than adding a step to the history.
  const openedHere = useRef(false);
  useEffect(() => {
    if (id === undefined) openedHere.current = false;
    else setSelected(id);
  }, [id, setSelected]);
  const card = phone && id !== undefined ? cards.find((c) => c.id === id) : undefined;
  return {
    phone,
    card,
    open: (cardId) => {
      setSelected(cardId);
      if (!phone) return;
      openedHere.current = true;
      router.push(boardHref(filter, cardId), { scroll: false });
    },
    back:
      card === undefined
        ? undefined
        : () => {
            if (openedHere.current) router.back();
            else router.replace(boardHref(filter), { scroll: false });
          },
  };
}
