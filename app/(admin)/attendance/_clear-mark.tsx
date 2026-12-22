import { useState } from "react";
import { Undo2 } from "lucide-react";
import type { AttendanceStatus } from "@/lib/types/api";

/** When a mark was last cleared (event time). See the double-tap note in the click handler. */
let lastClearedAt = -Infinity;

const srOnly: React.CSSProperties = {
  position: "absolute", width: 1, height: 1, margin: -1, padding: 0, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0,
};

/**
 * Takes a mark back to Unmarked (client, Nov 2026: "unselect attendance for admin roles"). It is
 * its own button, not a second tap on the mark: double-taps on an iPad used to clear marks by
 * accident. The API refuses it to anyone but coordinators and admins, so show it to them only.
 *
 * With nothing to clear it keeps its space but is hidden. If it came and went, the other buttons
 * would move under someone's finger as they mark down the list.
 *
 * Put `data-mark-row` on the row and `data-mark-name` with `tabIndex={-1}` on the star's name.
 */
export default function ClearMarkButton({ starName, status, onClear }: {
  starName: string;
  status: AttendanceStatus;
  onClear: () => void;
}) {
  const [cleared, setCleared] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ss-btn"
        style={{ fontSize: "var(--fs-meta)", padding: "0 10px", gap: 5, visibility: status === "Unmarked" ? "hidden" : undefined }}
        aria-label={`Clear mark: ${starName}`}
        title="Clear this mark, so the star is unmarked again"
        onClick={(e) => {
          // With a filter on ("Present"), a cleared star leaves the list and the next one moves up
          // under the same finger, so the second half of a double-tap would clear that star too.
          if (e.timeStamp - lastClearedAt < 500) return;
          lastClearedAt = e.timeStamp;
          // This button is about to hide. Focus goes to the star's name, not to a mark button: a
          // repeated Enter there would mark the star Present.
          e.currentTarget.closest("[data-mark-row]")?.querySelector<HTMLElement>("[data-mark-name]")?.focus();
          setCleared(true);
          onClear();
        }}
      >
        <Undo2 className="ss-btn-icon" aria-hidden="true" />
        Clear
      </button>
      <span role="status" style={srOnly}>{cleared && status === "Unmarked" ? `Mark cleared: ${starName}` : ""}</span>
    </>
  );
}
