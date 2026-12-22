import { useCallback, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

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
