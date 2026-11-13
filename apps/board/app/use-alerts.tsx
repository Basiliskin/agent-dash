'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { CardSummaryView } from '@agent-board/events';
import { newAlerts, notificationsOn } from '../lib/alerts';

const SWITCHED_OFF_KEY = 'agent-board:notifications-off';

function readSwitchedOff(): boolean {
  try {
    return localStorage.getItem(SWITCHED_OFF_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSwitchedOff(off: boolean): void {
  try {
    if (off) localStorage.setItem(SWITCHED_OFF_KEY, '1');
    else localStorage.removeItem(SWITCHED_OFF_KEY);
  } catch {
    // Storage blocked: the switch lasts until the tab closes.
  }
}

/**
 * Sends a browser notification for each alert between refreshes of the board, while notifications are on.
 * Returns a button to switch them on (asking the browser's permission) or off.
 */
export function useAlerts(cards: readonly CardSummaryView[] | undefined): ReactElement | null {
  // Read after mounting: the server render has no Notification, and both renders must match.
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>();
  const [switchedOff, setSwitchedOff] = useState(false);
  const previous = useRef<readonly CardSummaryView[]>(undefined);
  const on = notificationsOn(permission, switchedOff);

  useEffect(() => {
    if (typeof Notification === 'undefined') return;
    setSupported(true);
    setPermission(Notification.permission);
    setSwitchedOff(readSwitchedOff());
  }, []);

  useEffect(() => {
    if (!cards) return;
    const alerts = newAlerts(previous.current, cards);
    previous.current = cards;
    if (!on) return;
    for (const alert of alerts) {
      const notification = new Notification(alert.title, { body: alert.body, tag: `${alert.cardId}:${alert.title}` });
      notification.onclick = () => {
        window.focus();
        window.location.assign(`/cards/${alert.cardId}`);
      };
    }
  }, [cards, on]);

  if (!supported) return null;
  const toggle = () => {
    if (on) {
      writeSwitchedOff(true);
      setSwitchedOff(true);
      return;
    }
    writeSwitchedOff(false);
    setSwitchedOff(false);
    void Notification.requestPermission().then(setPermission);
  };
  return (
    <button type="button" className="link-button" onClick={toggle}>
      {on ? 'Notifications on' : 'Notifications off'}
    </button>
  );
}
