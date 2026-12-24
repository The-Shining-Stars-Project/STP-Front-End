"use client";

import { useRef, useState } from "react";
import { AlertCircle, CalendarOff, Check, Loader2, Trash2, X } from "lucide-react";
import { closedDaysApi } from "@/lib/api/closedDays";
import { describeApiError } from "@/lib/api/client";
import { parseLocalDate } from "@/lib/format";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { useEscapeKey } from "@/lib/useEscapeKey";
import type { ClosedDayDto, ClosedDaySavedDto, ProgramSummaryDto } from "@/lib/types/api";
import ProgramPills from "../components/ProgramPills";

/** Must match ClosedDayRules.ReasonMax in the API. */
const REASON_MAX = 200;

const day = (iso: string, withYear: boolean) =>
  parseLocalDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });

/** "Jan 18, 2027", or "Dec 21, 2026 to Jan 8, 2027". */
export const closedDates = (c: { startDate: string; endDate: string }): string =>
  c.startDate === c.endDate
    ? day(c.startDate, true)
    : `${day(c.startDate, c.startDate.slice(0, 4) !== c.endDate.slice(0, 4))} to ${day(c.endDate, true)}`;

/** "No class: MLK Day", or "MJC, no class: Theater in use" when only one program is off. */
export const closedLabel = (c: ClosedDayDto): string => `${c.programId ? `${c.programName ?? "One program"}, no class` : "No class"}: ${c.reason}`;

/** Said after a save: the day may not be in the month on screen. Ends with any class already held on it. */
export function closedSavedText({ closedDay, classesHeld }: ClosedDaySavedDto): string {
  const saved = `Saved. ${closedLabel(closedDay)}, ${closedDates(closedDay)}.`;
  if (classesHeld.length === 0) return saved;
  const byProgram = new Map<string, string[]>();
  for (const c of classesHeld) byProgram.set(c.programName, [...(byProgram.get(c.programName) ?? []), day(c.date, false)]);
  const list = [...byProgram].map(([name, dates]) => `${name} on ${dates.join(", ")}`).join("; ");
  return `${saved} Attendance was already taken for ${list}. Those marks stay and still count in reports.`;
}

const inputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box",
  border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)",
  padding: "8px 12px", fontSize: 13, color: "var(--fg)", background: "var(--surface)",
};

/** Adds, changes or removes a closed day. Coordinators and admins only, like the API. */
export function ClosedDayModal({ programs, defaultDate, existing, onClose, onSaved, onRemoved }: {
  programs: ProgramSummaryDto[];
  defaultDate: string;
  /** Null for a new one. */
  existing: ClosedDayDto | null;
  onClose: () => void;
  onSaved: (saved: ClosedDaySavedDto) => void;
  onRemoved: () => void;
}) {
  const [reason, setReason] = useState(existing?.reason ?? "");
  const [first, setFirst] = useState(existing?.startDate ?? defaultDate);
  const [last, setLast] = useState(existing?.endDate ?? defaultDate);
  // Not worked out from the two boxes: a longer break's dates can match for a moment while being changed.
  const [oneDay, setOneDay] = useState(!existing || existing.startDate === existing.endDate);
  const [programId, setProgramId] = useState<string | null>(existing?.programId ?? null);
  const [busy, setBusy] = useState<null | "save" | "remove">(null);
  const [error, setError] = useState<string | null>(null);
  const [askRemove, setAskRemove] = useState(false);
  // The button that confirms appears near the first one, so the second half of a double-tap must not hit it.
  const askedAt = useRef(-Infinity);

  const panel = useDialogFocus<HTMLDivElement>();
  useEscapeKey(() => { if (askRemove) setAskRemove(false); else onClose(); }, busy === null);

  const wrongOrder = first !== "" && last !== "" && last < first;
  const canSave = reason.trim() !== "" && first !== "" && last !== "" && !wrongOrder && busy === null;

  async function save() {
    if (!canSave) return;
    setBusy("save");
    setError(null);
    const dto = { reason: reason.trim(), startDate: first, endDate: last, programId };
    try {
      onSaved(existing ? await closedDaysApi.update(existing.id, dto) : await closedDaysApi.create(dto));
    } catch (e) {
      setError(describeApiError(e, "Couldn't save the closed day. Try again."));
      setBusy(null);
    }
  }

  async function remove(tap: { timeStamp: number }) {
    if (!existing || tap.timeStamp - askedAt.current < 500) return;
    setBusy("remove");
    setError(null);
    try {
      await closedDaysApi.remove(existing.id);
      onRemoved();
    } catch (e) {
      setError(describeApiError(e, "Couldn't remove the closed day. Try again."));
      setBusy(null);
      setAskRemove(false);
    }
  }

  const spinner = <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} />;
  const label = (text: string, htmlFor: string) => <label className="ss-label" htmlFor={htmlFor} style={{ display: "block", marginBottom: 6 }}>{text}</label>;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(43,42,38,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: "var(--space-4)" }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="closed-day-title" tabIndex={-1}
        style={{ background: "var(--surface)", borderRadius: "var(--r-lg)", width: "min(440px, 100%)", display: "flex", flexDirection: "column", border: "0.5px solid var(--border-hover)", maxHeight: "90vh" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, padding: "var(--space-4)", borderBottom: "0.5px solid var(--border)", flexShrink: 0 }}>
          <div>
            <h3 id="closed-day-title" style={{ fontSize: 15, fontWeight: 500, margin: "0 0 2px" }}>{existing ? "Edit closed day" : "Add closed day"}</h3>
            <div style={{ fontSize: 12, color: "var(--fg-secondary)" }}>Attendance won&apos;t ask for a class on these days</div>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} disabled={busy !== null}
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--fg-secondary)", width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", margin: "-6px -6px 0 0" }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <form id="closed-day-form" onSubmit={(e) => { e.preventDefault(); void save(); }}
          style={{ padding: "var(--space-4)", display: "flex", flexDirection: "column", gap: "var(--space-4)", overflowY: "auto" }}>
          <div>
            {label("Reason", "closed-reason")}
            <input id="closed-reason" type="text" autoFocus value={reason} maxLength={REASON_MAX} placeholder="e.g. MLK Day" onChange={(e) => setReason(e.target.value)} style={inputStyle} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "var(--space-3)" }}>
            <div>
              {label("First day", "closed-first")}
              <input id="closed-first" type="date" value={first} style={inputStyle}
                onChange={(e) => {
                  const next = e.target.value;
                  // One day stays one day when it is moved. A longer break keeps its last day: typing a date passes
                  // through later ones on the way, and the message below covers a real mix-up.
                  if (oneDay) setLast(next);
                  setFirst(next);
                }} />
            </div>
            <div>
              {label("Last day", "closed-last")}
              <input id="closed-last" type="date" value={last} min={first || undefined} onChange={(e) => { setLast(e.target.value); setOneDay(e.target.value === first); }} style={inputStyle} aria-invalid={wrongOrder} aria-describedby={wrongOrder ? "closed-order" : undefined} />
            </div>
          </div>
          {wrongOrder && <div id="closed-order" role="alert" style={{ marginTop: -8, fontSize: 12, color: "var(--danger-text)" }}>The last day is before the first day.</div>}
          <div>
            <div className="ss-label" style={{ marginBottom: 8 }}>Program</div>
            <ProgramPills programs={programs} value={programId} onChange={setProgramId} allLabel="All programs" />
          </div>
        </form>

        {error && (
          <div role="alert" style={{ display: "flex", gap: 8, margin: "0 var(--space-4) var(--space-3)", padding: "8px 12px", borderRadius: "var(--r-md)", background: "var(--danger-fill)", color: "var(--danger-text)", fontSize: 13 }}>
            <AlertCircle aria-hidden="true" style={{ width: 14, height: 14, marginTop: 2, flexShrink: 0 }} />{error}
          </div>
        )}

        {askRemove && existing ? (
          <div role="group" aria-label="Remove closed day" style={{ padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)", display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
            <div role="alert" style={{ fontSize: 13, lineHeight: 1.5 }}>
              <strong style={{ fontWeight: 600 }}>
                Remove {existing.reason}, {closedDates(existing)}{existing.startDate !== existing.endDate && " (every day)"}?
              </strong>{" "}
              Attendance will ask for {existing.programId ? `${existing.programName ?? "that program"}'s` : "every program's"} classes again. If only one class is on, keep this and use Take attendance anyway on the Attendance page.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <button className="ss-btn" type="button" autoFocus disabled={busy !== null} onClick={(e) => { if (e.timeStamp - askedAt.current >= 500) setAskRemove(false); }}>Keep it</button>
              <button className="ss-btn ss-btn-danger" type="button" disabled={busy !== null} onClick={(e) => void remove(e)}>
                {busy === "remove" ? spinner : <Trash2 className="ss-btn-icon" />}{busy === "remove" ? "Removing…" : "Remove closed day"}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", flexShrink: 0 }}>
            {existing && (
              <button className="ss-btn" type="button" disabled={busy !== null} style={{ color: "var(--danger-text)" }}
                onClick={(e) => { askedAt.current = e.timeStamp; setAskRemove(true); }}>
                <Trash2 className="ss-btn-icon" />Remove
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button className="ss-btn" type="button" onClick={onClose} disabled={busy !== null}>Cancel</button>
            <button className="ss-btn ss-btn-primary" type="submit" form="closed-day-form" disabled={!canSave}>
              {busy === "save" ? spinner : existing ? <Check className="ss-btn-icon" /> : <CalendarOff className="ss-btn-icon" />}
              {busy === "save" ? "Saving…" : existing ? "Save changes" : "Add closed day"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
