import type { AutoEvent, BoardEvent } from '@agent-board/events';

/** Auto's own events: the card's switch, and a reply the user undid or that failed. */
export function describeAutoEvent(event: AutoEvent): string {
  switch (event.type) {
    case 'card.auto_set':
      return event.on === null ? 'Auto follows Settings again' : `Turned Auto ${event.on ? 'on' : 'off'} for this card`;
    case 'card.auto_undone':
      return `Undid Auto’s reply: ${event.reply}${event.merge === true ? '. Auto merge is off' : ''}`;
    case 'card.auto_failed':
      return `Auto’s reply failed: ${event.reply}. ${sentence(event.message)}${event.merge === true ? ' Auto merge is off' : ''}`;
    case 'card.auto_merge_set':
      return `Turned Auto merge ${event.on ? 'on' : 'off'}`;
  }
}

/** GitHub's message ends in a full stop, so the board's words after it read as their own sentence. */
function sentence(message: string): string {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

export function isAutoEvent(event: BoardEvent): event is AutoEvent {
  return event.type.startsWith('card.auto_');
}
