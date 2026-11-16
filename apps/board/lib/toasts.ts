/** A short message that confirms a click, such as copying to the clipboard or a server call that succeeded. */
export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'ok' | 'bad';
  /** A button on the toast, such as Undo; the toast stays longer so there is time to click it. */
  readonly action?: ToastAction;
}

export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

/** How long a toast stays before it goes by itself. */
export const TOAST_MS = 2500;

/** How long a toast with a button stays. */
export const ACTION_TOAST_MS = 6000;

/** How long this toast stays before it goes by itself. */
export function toastMs(toast: Pick<Toast, 'action'>): number {
  return toast.action ? ACTION_TOAST_MS : TOAST_MS;
}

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
