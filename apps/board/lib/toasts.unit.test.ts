import { describe, expect, it } from 'vitest';
import { ACTION_TOAST_MS, MAX_TOASTS, TOAST_MS, addToast, dropToast, toastMs, type Toast } from './toasts';

const toast = (id: number): Toast => ({ id, text: `t${String(id)}`, tone: 'ok' });

describe('addToast', () => {
  it('puts the new toast last', () => {
    expect(addToast([toast(1)], toast(2)).map((t) => t.id)).toEqual([1, 2]);
  });

  it('drops the oldest past the limit', () => {
    const many = [1, 2, 3].map(toast);
    expect(MAX_TOASTS).toBe(3);
    expect(addToast(many, toast(4)).map((t) => t.id)).toEqual([2, 3, 4]);
  });
});

describe('dropToast', () => {
  it('removes only the toast with that id', () => {
    expect(dropToast([toast(1), toast(2)], 1).map((t) => t.id)).toEqual([2]);
    expect(dropToast([toast(1)], 9).map((t) => t.id)).toEqual([1]);
  });
});

describe('TOAST_MS', () => {
  it('keeps a toast long enough to read', () => {
    expect(TOAST_MS).toBeGreaterThanOrEqual(2000);
  });
});

describe('toastMs', () => {
  it('keeps a toast with a button, such as Undo, longer than a plain one', () => {
    expect(toastMs({})).toBe(TOAST_MS);
    expect(toastMs({ action: { label: 'Undo', run: () => undefined } })).toBe(ACTION_TOAST_MS);
    expect(ACTION_TOAST_MS).toBeGreaterThan(TOAST_MS);
  });
});
