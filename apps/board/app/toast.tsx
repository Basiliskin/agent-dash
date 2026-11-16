'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { addToast, dropToast, toastMs, type Toast, type ToastAction } from '../lib/toasts';

type Show = (text: string, tone?: Toast['tone'], action?: ToastAction) => void;

const ToastContext = createContext<Show | undefined>(undefined);

/** Shows a toast in the corner of every page. */
export function useToast(): Show {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast is used outside ToastProvider');
  return show;
}

/** Holds the toasts and shows them over the page, each going by itself after a moment. */
export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const show = useCallback<Show>((text, tone = 'ok', action) => {
    const id = ++nextId.current;
    const toast: Toast = { id, text, tone, ...(action ? { action } : {}) };
    setToasts((now) => addToast(now, toast));
    setTimeout(() => {
      setToasts((now) => dropToast(now, id));
    }, toastMs(toast));
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action?.run();
                  setToasts((now) => dropToast(now, t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Copies text to the clipboard and says in a toast whether it worked. */
export function useCopy(): (text: string, what: string) => void {
  const show = useToast();
  return (text, what) => {
    // Through a promise: off localhost over plain http there is no clipboard, and that should toast, not throw.
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => {
          show(`${what} copied`);
        },
        () => {
          show(`Could not copy the ${what.toLowerCase()}`, 'bad');
        },
      );
  };
}
