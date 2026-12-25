import { useCallback, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import type { AttendanceStatus } from "@/lib/types/api";

/** The time on the same clock as a tap's `timeStamp`, to tell a double-tap from two separate taps. */
export const tapClock = () => performance.now();

type FailedMark = { name: string; reason: string };
const NONE: ReadonlyMap<string, FailedMark> = new Map();

/**
 * The marks that didn't save and were put back, by record. A star stays listed until a mark for
 * THAT star saves: one shared error line was wiped by the very next tap, so a teacher going down
 * the list never learned that an earlier star was blank again.
 */
export function useFailedMarks() {
  const [failed, setFailed] = useState(NONE);
  const markFailed = useCallback((recordId: string, name: string, reason: string) =>
    setFailed((m) => new Map(m).set(recordId, { name, reason })), []);
  const markSaved = useCallback((recordId: string) =>
    setFailed((m) => {
      if (!m.has(recordId)) return m;
      const next = new Map(m);
      next.delete(recordId);
      return next;
    }), []);
  const clearFailed = useCallback(() => setFailed(NONE), []);
  return { failed, markFailed, markSaved, clearFailed };
}

/** One tapped mark. `from` is what to go back to if it isn't saved. */
type Tap = { from: AttendanceStatus; to: AttendanceStatus; saving: boolean; failed: boolean; done: Promise<void> };

/**
 * The marks on their way to the server, by record. A register read while one is on its way can still
 * hold the old mark, so anything that reads a register must go through `newestMarks`.
 */
export function useSavingMarks() {
  const taps = useRef(new Map<string, Tap>());
  const [savingCount, setSavingCount] = useState(0);

  /**
   * Sends one mark, after any earlier one for the same star: sent side by side, the first tap could be
   * stored last. `failed` gets the mark to put back, and is only called for a star's newest tap.
   */
  const sendMark = useCallback((
    recordId: string, change: { from: AttendanceStatus; to: AttendanceStatus }, send: () => Promise<unknown>,
    saved: () => void, failed: (e: unknown, back: AttendanceStatus) => void,
  ) => {
    const last = taps.current.get(recordId);
    const earlier = last?.saving ? last : null;
    const tap: Tap = { ...change, saving: true, failed: false, done: Promise.resolve() };
    taps.current.set(recordId, tap);
    setSavingCount((n) => n + 1);
    tap.done = (async () => {
      await earlier?.done;
      try {
        await send();
        tap.saving = false;
        saved();
      } catch (e) {
        // Two quick taps that both fail: go back to the mark before them, not to the first tap.
        if (earlier?.failed) tap.from = earlier.from;
        tap.failed = true;
        tap.saving = false;
        if (taps.current.get(recordId) === tap) failed(e, tap.from);
      } finally {
        setSavingCount((n) => n - 1);
      }
    })();
  }, []);

  /**
   * Waits until no mark is saving (one star's, or all), marks tapped meanwhile included. Returns the records
   * whose newest mark failed: a tap that failed but was then replaced by one that saved is fine. Never rejects.
   */
  const marksDone = useCallback(async (recordId?: string) => {
    const waited = new Set<string>();
    const saving = () => [...taps.current].filter(([id, tap]) => tap.saving && (!recordId || id === recordId));
    for (let now = saving(); now.length > 0; now = saving()) {
      now.forEach(([id]) => waited.add(id));
      await Promise.all(now.map(([, tap]) => tap.done));
    }
    return new Set([...waited].filter((id) => taps.current.get(id)?.failed));
  }, []);

  /** Call before reading a register. The result turns a mark in the answer into the newest one for that star. */
  const newestMarks = useCallback(() => {
    const before = new Map(taps.current);
    const saving = new Set([...before].filter(([, tap]) => tap.saving).map(([id]) => id));
    return (recordId: string, answered: AttendanceStatus): AttendanceStatus => {
      const tap = taps.current.get(recordId);
      const newer = tap && !tap.failed && (saving.has(recordId) || tap !== before.get(recordId));
      return newer ? tap.to : answered;
    };
  }, []);

  return { sendMark, marksDone, newestMarks, savingMarks: savingCount > 0 };
}

/** Names the stars whose mark was undone. It sticks to the top, because the row may be far down the list. */
export function FailedMarksBar({ failed, onDismiss }: {
  failed: ReadonlyMap<string, FailedMark>;
  onDismiss: () => void;
}) {
  if (failed.size === 0) return null;
  const rows = [...failed.values()];
  return (
    <div className="ss-alert is-danger" role="alert"
      style={{ position: "sticky", top: "var(--space-2)", zIndex: 20, marginBottom: "var(--space-3)" }}>
      <AlertTriangle aria-hidden="true" />
      <span className="ss-alert-text">
        <strong>Not saved, so the mark was undone: {rows.map((r) => r.name).join(", ")}.</strong>{" "}
        {rows[rows.length - 1].reason}
      </span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss"
        style={{ border: "none", background: "none", cursor: "pointer", color: "inherit", minWidth: 34, minHeight: 34, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <X style={{ width: 14, height: 14 }} />
      </button>
    </div>
  );
}
