'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { CardSummaryView, LessonView } from '@agent-board/events';
import { newAlerts, newLessonAlerts, notificationsOn, type Alert } from '../lib/alerts';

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

function notify(alert: Alert): void {
  const notification = new Notification(alert.title, { body: alert.body, tag: `${alert.cardId}:${alert.title}` });
  notification.onclick = () => {
    window.focus();
    window.location.assign(alert.href ?? `/cards/${alert.cardId}`);
  };
}

/**
 * Sends a browser notification for each alert between refreshes of the board, while notifications are on:
 * cards that need the user, and lessons whose draft is ready.
 * Returns a button to switch them on (asking the browser's permission) or off; when `slim`, only its icon.
 */
export function useAlerts(
  cards: readonly CardSummaryView[] | undefined,
  lessons: readonly LessonView[] | undefined,
  slim: boolean,
): ReactElement | null {
  // Read after mounting: the server render has no Notification, and both renders must match.
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>();
  const [switchedOff, setSwitchedOff] = useState(false);
  const previous = useRef<readonly CardSummaryView[]>(undefined);
  const previousLessons = useRef<readonly LessonView[]>(undefined);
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
    if (on) alerts.forEach(notify);
  }, [cards, on]);

  useEffect(() => {
    if (!lessons) return;
    const alerts = newLessonAlerts(previousLessons.current, lessons);
    previousLessons.current = lessons;
    if (on) alerts.forEach(notify);
  }, [lessons, on]);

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
  return <AlertsSwitch on={on} slim={slim} onToggle={toggle} />;
}

interface SwitchProps {
  readonly on: boolean;
  readonly slim: boolean;
  readonly onToggle: () => void;
}

/** The notifications switch: its state in words, or only a bell when the sidebar is slim. */
function AlertsSwitch({ on, slim, onToggle }: SwitchProps): ReactElement {
  const label = on ? 'Notifications on' : 'Notifications off';
  return (
    <button
      type="button"
      className={`link-button${slim ? ' sidebar-alerts-icon' : ''}`}
      onClick={onToggle}
      title={slim ? `${label}: click to switch ${on ? 'off' : 'on'}` : undefined}
      aria-label={slim ? 'Notifications' : undefined}
      aria-pressed={slim ? on : undefined}
    >
      {slim ? (on ? '🔔' : '🔕') : label}
    </button>
  );
}
