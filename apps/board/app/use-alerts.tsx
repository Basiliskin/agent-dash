'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { CardSummaryView, LessonView } from '@agent-board/events';
import { newAlerts, newLessonAlerts, notificationsOn, playsSound, type Alert } from '../lib/alerts';

const SWITCHED_OFF_KEY = 'agent-board:notifications-off';
const SOUND_OFF_KEY = 'agent-board:sound-off';

function readSwitchedOff(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSwitchedOff(key: string, off: boolean): void {
  try {
    if (off) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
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

let audio: AudioContext | undefined;

/** The board's audio, made on first use; a browser keeps it silent until the user has clicked the page once. */
function audioContext(): AudioContext | undefined {
  if (typeof AudioContext === 'undefined') return undefined;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume();
  return audio;
}

/** A short, soft two-note chime, made in the browser so there is no sound file to load. */
function chime(): void {
  const context = audioContext();
  if (!context) return;
  [880, 1320].forEach((frequency, i) => {
    const start = context.currentTime + i * 0.15;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.3);
  });
}

/** Whether the user switched the chime off, and the switch for it; when `slim`, only its icon. */
function useSound(slim: boolean): { soundOff: boolean; soundSwitch: ReactElement } {
  const [soundOff, setSoundOff] = useState(false);
  useEffect(() => {
    setSoundOff(readSwitchedOff(SOUND_OFF_KEY));
  }, []);
  const toggle = () => {
    writeSwitchedOff(SOUND_OFF_KEY, !soundOff);
    setSoundOff(!soundOff);
    // Clicking the switch on wakes the audio, so the next chime is heard.
    if (soundOff) chime();
  };
  const soundSwitch = (
    <Switch
      on={!soundOff}
      slim={slim}
      onToggle={toggle}
      words={['Sound on', 'Sound off']}
      icons={['🔊', '🔇']}
      name="Sound"
    />
  );
  return { soundOff, soundSwitch };
}

/** Whether notifications are on, and the switch for them, when the browser has them; when `slim`, only its icon. */
function useNotifications(slim: boolean): { on: boolean; notificationsSwitch: ReactElement | null } {
  // Read after mounting: the server render has no Notification, and both renders must match.
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>();
  const [switchedOff, setSwitchedOff] = useState(false);
  const on = notificationsOn(permission, switchedOff);
  useEffect(() => {
    if (typeof Notification === 'undefined') return;
    setSupported(true);
    setPermission(Notification.permission);
    setSwitchedOff(readSwitchedOff(SWITCHED_OFF_KEY));
  }, []);
  const toggle = () => {
    writeSwitchedOff(SWITCHED_OFF_KEY, on);
    setSwitchedOff(on);
    if (!on) void Notification.requestPermission().then(setPermission);
  };
  const notificationsSwitch = supported ? (
    <Switch
      on={on}
      slim={slim}
      onToggle={toggle}
      words={['Notifications on', 'Notifications off']}
      icons={['🔔', '🔕']}
      name="Notifications"
    />
  ) : null;
  return { on, notificationsSwitch };
}

/**
 * Sends a browser notification for each alert between refreshes of the board, while notifications are on:
 * cards that need the user, and lessons whose draft is ready; a card that needs the user also plays a chime.
 * Returns the switches: notifications on (asking the browser's permission) or off, and the sound; when `slim`,
 * only their icons.
 */
export function useAlerts(
  cards: readonly CardSummaryView[] | undefined,
  lessons: readonly LessonView[] | undefined,
  slim: boolean,
): ReactElement {
  const previous = useRef<readonly CardSummaryView[]>(undefined);
  const previousLessons = useRef<readonly LessonView[]>(undefined);
  const { on, notificationsSwitch } = useNotifications(slim);
  const { soundOff, soundSwitch } = useSound(slim);

  useEffect(() => {
    if (!cards) return;
    const alerts = newAlerts(previous.current, cards);
    previous.current = cards;
    if (on) alerts.forEach(notify);
    if (playsSound(alerts, soundOff)) chime();
  }, [cards, on, soundOff]);

  useEffect(() => {
    if (!lessons) return;
    const alerts = newLessonAlerts(previousLessons.current, lessons);
    previousLessons.current = lessons;
    if (on) alerts.forEach(notify);
  }, [lessons, on]);

  return (
    <>
      {notificationsSwitch}
      {soundSwitch}
    </>
  );
}

interface SwitchProps {
  readonly on: boolean;
  readonly slim: boolean;
  readonly onToggle: () => void;
  /** Its state in words, on then off. */
  readonly words: readonly [string, string];
  /** Its state as an icon when the sidebar is slim, on then off. */
  readonly icons: readonly [string, string];
  readonly name: string;
}

/** An alerts switch: its state in words, or only an icon when the sidebar is slim. */
function Switch({ on, slim, onToggle, words, icons, name }: SwitchProps): ReactElement {
  const label = on ? words[0] : words[1];
  return (
    <button
      type="button"
      className={`link-button${slim ? ' sidebar-alerts-icon' : ''}`}
      onClick={onToggle}
      title={slim ? `${label}: click to switch ${on ? 'off' : 'on'}` : undefined}
      aria-label={slim ? name : undefined}
      aria-pressed={slim ? on : undefined}
    >
      {slim ? (on ? icons[0] : icons[1]) : label}
    </button>
  );
}
