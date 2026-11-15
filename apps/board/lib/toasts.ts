/** A short message that confirms a click the page shows no other sign of, such as copying to the clipboard. */
export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'ok' | 'bad';
}

/** How long a toast stays before it goes by itself. */
export const TOAST_MS = 2500;

/** The most toasts shown at once; older ones make way. */
export const MAX_TOASTS = 3;

/** The toasts after a new one arrives: it goes last, and the oldest drop past the limit. */
export function addToast(toasts: readonly Toast[], toast: Toast): Toast[] {
  return [...toasts, toast].slice(-MAX_TOASTS);
}

/** The toasts after one is gone, by its id. */
export function dropToast(toasts: readonly Toast[], id: number): Toast[] {
  return toasts.filter((t) => t.id !== id);
}
