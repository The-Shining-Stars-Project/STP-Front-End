"use client";

import { useCallback, useRef } from "react";

/**
 * Saves still on their way, by month. A page that reads a month waits for that month's saves first:
 * otherwise the answer can hold what was there before the save, and the next save puts it back.
 */
export function usePendingSaves() {
  const running = useRef(new Map<string, Promise<unknown>>());

  const trackSave = useCallback(<T,>(month: string, save: Promise<T>): Promise<T> => {
    const all = Promise.allSettled([running.current.get(month), save]);
    running.current.set(month, all);
    void all.then(() => { if (running.current.get(month) === all) running.current.delete(month); });
    return save;
  }, []);

  /**
   * Sends a save after the earlier ones it could clash with: sent side by side, the first tap could be
   * stored last. `field` names the one thing it changes. Without it the save touches the whole month, so
   * it waits for all of that month's saves, and later ones wait for it.
   */
  const saveInOrder = useCallback(<T,>(month: string, send: () => Promise<T>, field?: string): Promise<T> => {
    const now = (key: string) => running.current.get(key);
    const earlier = field ? Promise.all([now(`${month}|*`), now(`${month}|${field}`)]) : now(month);
    const save = (async () => { await earlier; return send(); })();
    void trackSave(`${month}|${field ?? "*"}`, save);
    return trackSave(month, save);
  }, [trackSave]);

  /** Resolves once every save for that month has been answered. Never rejects. */
  const savesDone = useCallback(async (month: string) => { await running.current.get(month); }, []);

  return { trackSave, saveInOrder, savesDone };
}
