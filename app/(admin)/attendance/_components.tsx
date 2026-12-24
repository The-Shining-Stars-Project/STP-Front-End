"use client";

import { Fragment, useEffect, useState } from "react";
import { parseLocalDate } from "@/lib/format";
import { programTint } from "@/lib/programColor";
import { attendanceApi } from "@/lib/api/attendance";
import {
  Users,
  UserX,
  Search,
  Check,
  X,
  MessageSquare,
  MessageSquareText,
  Loader2,
  ChevronRight,
  ArrowLeft,
  Clock,
  MapPin,
  Plus,
  Lock,
  Unlock,
  CalendarClock,
  CalendarOff,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { attendanceLabel, isManagementStatus } from "@/lib/attendanceStatus";
import ClearMarkButton from "./_clear-mark";
import { useEscapeKey } from "@/lib/useEscapeKey";
import type {
  ScheduledSessionDto,
  SessionRosterDto,
  AttendanceStatus,
  AttendanceNoteDto,
  AttendanceRosterEntryDto,
  ProgramSummaryDto,
} from "@/lib/types/api";
import { useDialogFocus } from "@/lib/useDialogFocus";


export const ATT_OPTS: { key: AttendanceStatus; icon: LucideIcon; label: string; cls: string }[] = [
  { key: "Present", icon: Check, label: "Present", cls: "present" },
  { key: "Absent", icon: X, label: "Absent", cls: "absent" },
  // Management-only (client, Sep 2026): the class moved, or no class was expected for this
  // star. Both count as marked but never move the attendance rate.
  { key: "Rescheduled", icon: CalendarClock, label: "Rescheduled", cls: "rescheduled" },
  { key: "NotScheduled", icon: CalendarOff, label: "Not scheduled", cls: "notscheduled" },
];

export const FILTERS = ["all", "present", "absent", "rescheduled", "not scheduled", "unmarked"] as const;
export type Filter = (typeof FILTERS)[number];

/** Not one of this star's days, and nobody has said they came. They are left out of the counts. */
export const notExpected = (e: AttendanceRosterEntryDto): boolean => e.offDay && e.status === "NotScheduled";

export const CARD_STATUS: Record<
  ScheduledSessionDto["status"],
  { label: string; bg: string; color: string; border: string }
> = {
  "not-started": { label: "Not started", bg: "var(--neutral-fill)", color: "var(--neutral-text)", border: "var(--border)" },
  "in-progress": { label: "In progress", bg: "var(--warning-fill)", color: "var(--warning-text)", border: "var(--warning-border)" },
  submitted:     { label: "Submitted",   bg: "var(--success-fill)", color: "var(--success-text)", border: "var(--success-border)" },
};

export function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function prettyDate(yyyyMMdd: string) {
  const d = parseLocalDate(yyyyMMdd);
  return d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}


// ── Note modal ────────────────────────────────────────────────────────────────

/** AttendanceNotes.Content column limit. Longer notes used to fail without a word (client, Oct 2026). */
export const NOTE_MAX_LENGTH = 1000;

/** The server's notes, plus any saved on this page while a refetch was in flight. */
export function mergeNotes(server: AttendanceNoteDto[], local: AttendanceNoteDto[]): AttendanceNoteDto[] {
  const known = new Set(server.map((n) => n.id));
  const extra = local.filter((n) => !known.has(n.id));
  return extra.length ? [...server, ...extra] : server;
}

/** "Add note" / "Notes (2)" beside a star, on the class roster and on an event. */
export function NoteButton({ count, starName, onClick }: { count: number; starName: string; onClick: () => void }) {
  const label = count ? `Notes (${count})` : "Add note";
  const Icon = count ? MessageSquareText : MessageSquare;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${starName}`}
      style={{
        background: "none",
        border: `0.5px solid ${count ? "var(--border-hover)" : "var(--border)"}`,
        borderRadius: 8, padding: "5px 9px", cursor: "pointer",
        color: count ? "var(--primary)" : "var(--fg-tertiary)",
        display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, whiteSpace: "nowrap",
      }}
    >
      <Icon style={{ width: 13, height: 13 }} />
      {label}
    </button>
  );
}

export function NoteModal({
  entry,
  dateLabel,
  noteText,
  setNoteText,
  noteType,
  setNoteType,
  saving,
  refreshing = false,
  error = null,
  onClose,
  onSave,
}: {
  entry: { displayName: string; notes: AttendanceNoteDto[] };
  dateLabel: string;
  noteText: string;
  setNoteText: (v: string) => void;
  noteType: "observation" | "concern";
  setNoteType: (v: "observation" | "concern") => void;
  saving: boolean;
  /** True while the roster is refetched so notes saved from another login show up. */
  refreshing?: boolean;
  /** A failed save (or refresh), already run through describeApiError. */
  error?: string | null;
  onClose: () => void;
  onSave: () => void;
}) {
  useEscapeKey(onClose, !saving);
  const panelRef = useDialogFocus<HTMLDivElement>();
  const nearLimit = noteText.length >= NOTE_MAX_LENGTH - 100;

  return (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(43,42,38,.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: "var(--space-4)" }}
        >
          <div role="dialog" aria-modal="true" ref={panelRef} aria-label={`Notes for ${entry.displayName}`} style={{ background: "var(--surface)", borderRadius: 12, padding: 24, width: "min(460px, calc(100vw - 32px))", display: "flex", flexDirection: "column", gap: 16, border: "0.5px solid var(--border-hover)", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 500, margin: "0 0 3px" }}>{entry.displayName}</h3>
                <div style={{ fontSize: 12, color: "var(--fg-tertiary)" }}>
                  {dateLabel}
                </div>
              </div>
              <button onClick={() => onClose()} disabled={saving} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--fg-tertiary)", padding: 2 }}>
                <X style={{ width: 16, height: 16 }} />
              </button>
            </div>

            {(entry.notes.length > 0 || refreshing) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div className="ss-label">Existing notes</div>
                  {refreshing && (
                    <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--fg-tertiary)" }}>
                      <Loader2 style={{ width: 11, height: 11, animation: "spin 1s linear infinite" }} />
                      Checking for new notes…
                    </span>
                  )}
                </div>
                {entry.notes.map((n) => (
                  <div key={n.id} style={{ border: "0.5px solid var(--border)", borderRadius: 8, padding: "8px 10px" }}>
                    <span className={`ss-notetag ${n.noteType}`} style={{ marginBottom: 4, display: "inline-block" }}>{n.noteType}</span>
                    {n.authorName && <span style={{ marginLeft: 8, fontSize: 12, color: "var(--fg-tertiary)" }}>{n.authorName}</span>}
                    <div style={{ fontSize: 13, color: "var(--fg)", overflowWrap: "anywhere" }}>{n.content}</div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="ss-label" htmlFor="note-text" style={{ display: "block", marginBottom: 6 }}>Add a note</label>
              <textarea
                id="note-text"
                rows={3}
                placeholder="What happened today…"
                value={noteText}
                maxLength={NOTE_MAX_LENGTH}
                aria-describedby="note-text-count"
                onChange={(e) => setNoteText(e.target.value)}
                style={{ width: "100%", boxSizing: "border-box", border: "0.5px solid var(--border-hover)", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontFamily: "inherit", resize: "vertical", background: "var(--surface)", color: "var(--fg)", outline: "none" }}
                autoFocus
              />
              <div
                id="note-text-count"
                style={{ marginTop: 4, textAlign: "right", fontSize: 11, fontVariantNumeric: "tabular-nums", color: nearLimit ? "var(--warning-text)" : "var(--fg-tertiary)" }}
              >
                {noteText.length} / {NOTE_MAX_LENGTH} characters{noteText.length >= NOTE_MAX_LENGTH ? " (limit reached)" : ""}
              </div>
            </div>
            <div>
              <div className="ss-label" style={{ marginBottom: 8 }}>Note type</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(["observation", "concern"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`ss-notetag ${t}`}
                    aria-pressed={noteType === t}
                    style={{ minHeight: 34, fontFamily: "inherit", border: `1.5px solid ${noteType === t ? "currentColor" : "transparent"}`, cursor: "pointer" }}
                    onClick={() => setNoteType(t)}
                  >
                    {noteType === t && <Check aria-hidden="true" style={{ width: 12, height: 12 }} />}
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            {error && (
              <div className="ss-alert is-danger" role="alert" style={{ padding: "8px 12px" }}>
                <AlertTriangle />
                <span className="ss-alert-text" style={{ fontSize: 13 }}>{error}</span>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="ss-btn" onClick={() => onClose()} disabled={saving}>Cancel</button>
              <button className="ss-btn ss-btn-primary" onClick={onSave} disabled={!noteText.trim() || noteText.length > NOTE_MAX_LENGTH || saving}>
                {saving ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Check className="ss-btn-icon" />}
                {saving ? "Saving…" : "Save note"}
              </button>
            </div>
          </div>
        </div>

  );
}

// ── Session card (landing) ──────────────────────────────────────────────────

export function SessionCard({ card, onOpen }: { card: ScheduledSessionDto; onOpen: () => void }) {
  const st = CARD_STATUS[card.status];
  const pct = card.totalCount > 0 ? Math.round((card.markedCount / card.totalCount) * 100) : 0;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="ss-card"
      style={{
        display: "flex", flexDirection: "column", padding: 0, overflow: "hidden",
        textAlign: "left", cursor: "pointer", border: "0.5px solid var(--border)", background: "var(--surface)",
      }}
    >
      <div style={{ background: `var(--${card.programSlug}-fill)`, padding: "var(--space-4)", borderBottom: "0.5px solid var(--border)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: "var(--space-2)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>
            <span className={`ss-dot ${card.programSlug}`} />
            {card.programName}
          </span>
          <span
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: "var(--r-sm)", whiteSpace: "nowrap",
              background: st.bg, color: st.color, border: `0.5px solid ${st.border}`,
            }}
          >
            {st.label}
          </span>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "var(--fg-secondary)" }}>
          {card.timeRange && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Clock style={{ width: 12, height: 12 }} />{card.timeRange}
            </span>
          )}
          {card.room && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <MapPin style={{ width: 12, height: 12 }} />{card.room}
            </span>
          )}
          {card.isAdHoc && (
            <span style={{ fontSize: 11, color: "var(--fg-tertiary)" }}>Ad-hoc</span>
          )}
          {card.closedReason && <NoClassTag reason={card.closedReason} />}
        </div>
      </div>

      <div style={{ padding: "var(--space-3) var(--space-4)", display: "flex", flexDirection: "column", gap: "var(--space-2)", flex: 1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: "var(--fg-secondary)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <Users style={{ width: 12, height: 12 }} />
            {card.markedCount} / {card.totalCount} marked
          </span>
          <span style={{ color: "var(--primary)", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 2 }}>
            {card.status === "submitted" ? "Review" : card.status === "not-started" ? "Take attendance" : "Continue"}
            <ChevronRight style={{ width: 13, height: 13 }} />
          </span>
        </div>
        <div className="ss-progress">
          <div className={`ss-progress-fill ${card.status === "submitted" ? "success" : "warning"}`} style={{ width: `${pct}%` }} />
        </div>
      </div>
    </button>
  );
}

// ── Closed days ───────────────────────────────────────────────────────────────

/** Marked as no class on the Calendar, but this class has marks or is open anyway. */
function NoClassTag({ reason }: { reason: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--fg)" }}>
      <CalendarOff aria-hidden="true" style={{ width: 12, height: 12, flexShrink: 0 }} />
      <span style={{ overflowWrap: "anywhere" }}>No class on the Calendar: {reason}</span>
    </span>
  );
}

/** Programs with no class that day, and why. A class held anyway can still be opened. */
export function NoClassList({ cards, spaced, busy, onOpen }: {
  cards: ScheduledSessionDto[];
  spaced: boolean;
  busy: boolean;
  onOpen: (programId: string) => void;
}) {
  return (
    <section aria-label="No class" style={{ marginTop: spaced ? "var(--space-5)" : 0 }}>
      <h3 style={{ margin: "0 0 var(--space-2)", fontSize: 15, fontWeight: 600 }}>No class</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, border: "0.5px solid var(--border)", borderRadius: "var(--r-lg)", background: "var(--surface)" }}>
        {cards.map((c, i) => (
          <li key={c.programId} style={{ display: "flex", alignItems: "center", gap: "4px 10px", flexWrap: "wrap", padding: "8px var(--space-4)", borderTop: i > 0 ? "0.5px solid var(--border)" : undefined }}>
            <CalendarOff aria-hidden="true" style={{ width: 14, height: 14, flexShrink: 0, color: "var(--fg-secondary)" }} />
            <span aria-hidden="true" className="ss-dot" style={{ background: programTint(c.colorHex).accent }} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>{c.programName}</span>
            <span style={{ flex: "1 1 160px", minWidth: 0, fontSize: 13, color: "var(--fg-secondary)", overflowWrap: "anywhere" }}>{c.closedReason}</span>
            <button type="button" className="ss-btn" disabled={busy} aria-label={`Take attendance anyway: ${c.programName}`} onClick={() => onOpen(c.programId)}>
              Take attendance anyway
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Ad-hoc starter ────────────────────────────────────────────────────────────

export function AdHocStarter({
  open, setOpen, options, value, setValue, onStart,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  options: ProgramSummaryDto[];
  value: string;
  setValue: (v: string) => void;
  onStart: () => void;
}) {
  if (!open) {
    return (
      <button
        type="button"
        className="ss-btn"
        style={{ marginTop: "var(--space-4)" }}
        onClick={() => setOpen(true)}
      >
        <Plus className="ss-btn-icon" />
        Start another session
      </button>
    );
  }

  return (
    <div
      style={{
        marginTop: "var(--space-4)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap",
        padding: "var(--space-3)", border: "0.5px solid var(--border)", borderRadius: "var(--r-md)", background: "var(--surface)",
      }}
    >
      <span className="ss-label" style={{ marginRight: 2 }}>Start an off-schedule session for</span>
      <select
        value={value}
        onChange={(e) => setValue(e.target.value)}
        style={{
          border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)", padding: "6px 10px",
          fontSize: 13, color: "var(--fg)", background: "var(--surface)", outline: "none",
        }}
      >
        <option value="">Select a program…</option>
        {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button type="button" className="ss-btn ss-btn-primary" disabled={!value} onClick={onStart}>
        <Plus className="ss-btn-icon" />Start
      </button>
      <button type="button" className="ss-btn" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

// ── Roster view ────────────────────────────────────────────────────────────────

export function RosterView({
  selected, locked, total, present, absent, marked, rescheduled = 0, notScheduled = 0, canManage = false,
  filter, setFilter, query, setQuery, visibleEntries, loadingRoster,
  onBack, onMark, onOpenNote, onSubmit, onReopen, submitting, th,
}: {
  selected: SessionRosterDto;
  locked: boolean;
  total: number; present: number; absent: number; marked: number;
  rescheduled?: number; notScheduled?: number;
  /** Shows the Rescheduled / Not scheduled and Clear buttons (coordinators and admins). */
  canManage?: boolean;
  filter: Filter; setFilter: (f: Filter) => void;
  query: string; setQuery: (q: string) => void;
  visibleEntries: SessionRosterDto["entries"];
  loadingRoster: boolean;
  onBack: () => void;
  onMark: (recordId: string, target: AttendanceStatus) => void;
  onOpenNote: (recordId: string) => void;
  onSubmit: () => void;
  /** Unlocks a submitted session. Shown to management only (the endpoint is ManagementWrite). */
  onReopen?: () => void;
  submitting: boolean;
  th: React.CSSProperties;
}) {
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : "0%");

  // By the star's days, never by their mark: a row must not jump away while someone marks down the list.
  const offDayRows = visibleEntries.filter((e) => e.offDay);
  const rows = offDayRows.length > 0 ? [...visibleEntries.filter((e) => !e.offDay), ...offDayRows] : visibleEntries;
  const weekday = `${parseLocalDate(selected.date).toLocaleDateString("en-US", { weekday: "long" })}s`;
  const leftOut = selected.entries.filter(notExpected).length;
  const someMayBeLeftOut = selected.entries.some((r) => r.mayMarkNotScheduled);
  const canSubmit = selected.entries.length > 0 && selected.entries.every((e) => e.status !== "Unmarked");

  // Pathways sessions record total hours (client rule) — saved on blur, in-place.
  const [hours, setHours] = useState<string>(selected.hoursLogged != null ? String(selected.hoursLogged) : "");
  const [hoursState, setHoursState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => {
    setHours(selected.hoursLogged != null ? String(selected.hoursLogged) : "");
    setHoursState("idle");
  }, [selected.sessionId, selected.hoursLogged]);

  async function saveHours() {
    const parsed = hours.trim() === "" ? null : Number(hours);
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0 || parsed > 24)) { setHoursState("error"); return; }
    if (parsed === (selected.hoursLogged ?? null)) return;
    setHoursState("saving");
    try {
      await attendanceApi.setSessionHours(selected.sessionId, parsed);
      setHoursState("saved");
    } catch {
      setHoursState("error");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={onBack}
        style={{
          display: "inline-flex", alignItems: "center", gap: 5, marginBottom: "var(--space-3)",
          background: "none", border: "none", cursor: "pointer", color: "var(--fg-secondary)", fontSize: 13, padding: 0,
        }}
      >
        <ArrowLeft style={{ width: 14, height: 14 }} />
        All sessions
      </button>

      {/* session header */}
      <div
        style={{
          background: `var(--${selected.programSlug}-fill)`, borderRadius: "var(--r-lg)",
          padding: "var(--space-4)", marginBottom: "var(--space-4)", border: "0.5px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: "0 0 4px", fontSize: 17, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 7 }}>
              <span className={`ss-dot ${selected.programSlug}`} />
              {selected.programName}
            </h2>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "var(--fg-secondary)" }}>
              {selected.timeRange && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Clock style={{ width: 12, height: 12 }} />{selected.timeRange}
                </span>
              )}
              {selected.room && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <MapPin style={{ width: 12, height: 12 }} />{selected.room}
                </span>
              )}
              {selected.closedReason && <NoClassTag reason={selected.closedReason} />}
              {selected.programTrack === "Pathways" && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Clock style={{ width: 12, height: 12 }} />
                  Hours
                  <input
                    type="number"
                    min={0}
                    max={24}
                    step={0.25}
                    value={hours}
                    disabled={locked}
                    placeholder="e.g. 6"
                    onChange={(e) => { setHours(e.target.value); setHoursState("idle"); }}
                    onBlur={saveHours}
                    style={{
                      width: 64, padding: "2px 6px", fontSize: 12, color: "var(--fg)",
                      border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-sm)",
                      background: "var(--surface)", outline: "none",
                    }}
                  />
                  {hoursState === "saving" && <span style={{ color: "var(--fg-tertiary)" }}>Saving…</span>}
                  {hoursState === "saved" && <span style={{ color: "var(--success-text)" }}>Saved</span>}
                  {hoursState === "error" && <span style={{ color: "var(--danger)" }}>0–24 only</span>}
                </span>
              )}
            </div>
          </div>
          {locked && (
            <span
              style={{
                display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 500,
                padding: "4px 10px", borderRadius: "var(--r-pill)",
                background: "var(--success-fill)", color: "var(--success-text)", border: "0.5px solid var(--success-border)",
              }}
            >
              <Lock style={{ width: 12, height: 12 }} />Submitted
            </span>
          )}
        </div>
      </div>

      {/* stats */}
      <div className="adm-statgrid" style={{ marginBottom: "var(--space-4)" }}>
        <div className="adm-stat">
          <span className="label">Present</span>
          <span className="num" style={{ color: "var(--success)" }}>{present}</span>
          <span className="delta muted"><Users />{pct(present)} of roster</span>
        </div>
        <div className="adm-stat">
          <span className="label">Absent</span>
          <span className="num" style={{ color: "var(--danger)" }}>{absent}</span>
          <span className="delta danger"><UserX />{pct(absent)} of roster</span>
        </div>
        {/* Shown from the start wherever such a mark can be made: appearing with the first one pushed the
            list down, and the next tap missed its star. */}
        {(canManage || someMayBeLeftOut || rescheduled > 0 || notScheduled > 0) && (
          <div className="adm-stat">
            <span className="label">Not counted</span>
            <span className="num" style={{ color: "var(--fg-secondary)" }}>{rescheduled + notScheduled}</span>
            <span className="delta muted"><CalendarClock />{rescheduled} rescheduled · {notScheduled} not scheduled</span>
          </div>
        )}
      </div>

      {/* roster card */}
      <div className="widget">
        <div className="widget-head" style={{ flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Roster</h3>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            {FILTERS.map((f) => (
              <span
                key={f}
                className={`ss-chip${filter === f ? " is-active" : ""}`}
                style={{ cursor: "pointer", textTransform: "capitalize" }}
                onClick={() => setFilter(f)}
              >
                {f}
              </span>
            ))}
          </div>
          <div className="search" style={{ display: "flex", alignItems: "center", gap: 6, border: "0.5px solid var(--border-hover)", borderRadius: 8, padding: "5px 10px", background: "var(--surface)" }}>
            <Search style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />
            <input
              type="text"
              placeholder="Search stars…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ border: "none", outline: "none", fontSize: 13, background: "transparent", width: 150 }}
            />
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "0.5px solid var(--border)" }}>
                <th style={th}>Star</th>
                <th style={{ ...th, textAlign: "center" }}>Status</th>
                <th style={{ ...th, textAlign: "center" }}>Note</th>
              </tr>
            </thead>
            <tbody>
              {loadingRoster ? (
                <tr><td colSpan={3} style={{ textAlign: "center", padding: "32px 16px", color: "var(--fg-tertiary)", fontSize: 13 }}>Loading roster…</td></tr>
              ) : visibleEntries.length === 0 ? (
                <tr><td colSpan={3} style={{ textAlign: "center", padding: "32px 16px", color: "var(--fg-tertiary)", fontSize: 13 }}>
                  {selected.entries.length === 0 ? "No active stars in this program." : "No stars match this filter."}
                </td></tr>
              ) : rows.map((r) => (
                <Fragment key={r.recordId}>
                {r === offDayRows[0] && (
                  <tr style={{ borderBottom: "0.5px solid var(--border)", background: "var(--bg-secondary)" }}>
                    <th colSpan={3} scope="rowgroup" style={{ padding: "8px 16px", textAlign: "left", fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
                      Not usually here on {weekday}
                      <span style={{ marginLeft: 8, fontWeight: 400, color: "var(--fg-secondary)" }}>Mark anyone who came</span>
                    </th>
                  </tr>
                )}
                <tr data-mark-row style={{ borderBottom: "0.5px solid var(--border)" }}>
                  <td style={{ padding: "10px 16px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="ss-avatar sm" style={{ background: `var(--${r.programSlug}-fill)`, color: `var(--${r.programSlug})`, border: `0.5px solid var(--${r.programSlug}-border)` }}>
                        {r.initials}
                      </span>
                      <div data-mark-name tabIndex={-1} style={{ fontSize: 13, fontWeight: 500 }}>{r.displayName}</div>
                    </div>
                  </td>
                  <td style={{ padding: "10px 16px", textAlign: "center" }}>
                    <div style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
                      {/* Teachers get Not scheduled on a star's other days and on closed days. It stays put
                          whatever the mark is, or the buttons would move under a double-tap. */}
                      {ATT_OPTS.filter((o) => canManage || !isManagementStatus(o.key) || (o.key === "NotScheduled" && r.mayMarkNotScheduled)).map((o) => {
                        const Icon = o.icon;
                        return (
                          <button
                            key={o.key}
                            className={`ss-att-btn ${o.cls}${r.status === o.key ? " is-selected" : ""}`}
                            title={locked ? "Session submitted — locked" : o.label}
                            aria-label={`${o.label}: ${r.displayName}`}
                            aria-pressed={r.status === o.key}
                            disabled={locked}
                            style={locked ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
                            onClick={() => onMark(r.recordId, o.key)}
                          >
                            <Icon />
                          </button>
                        );
                      })}
                      {/* Keeps Present and Absent in one column when only some rows have the third button. */}
                      {!canManage && someMayBeLeftOut && !r.mayMarkNotScheduled && !isManagementStatus(r.status) && (
                        <span className="ss-att-btn" aria-hidden="true" style={{ visibility: "hidden" }} />
                      )}
                      {/* A teacher can see (not change) a management status a coordinator set. */}
                      {!canManage && isManagementStatus(r.status) && !(r.status === "NotScheduled" && r.mayMarkNotScheduled) && (
                        <span className="ss-chip is-active" title="Set by a coordinator or admin">{attendanceLabel(r.status)}</span>
                      )}
                      {canManage && !locked && (
                        <ClearMarkButton starName={r.displayName} status={r.status} onClear={() => onMark(r.recordId, "Unmarked")} />
                      )}
                    </div>
                  </td>
                  <td style={{ padding: "10px 16px", textAlign: "center" }}>
                    <NoteButton count={r.notes.length} starName={r.displayName} onClick={() => onOpenNote(r.recordId)} />
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderTop: "0.5px solid var(--border)", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 13, color: "var(--fg-secondary)" }}>
            <span>{marked} of {total} marked</span>
            {leftOut > 0 && <span>· {leftOut} not here on {weekday}</span>}
            {!locked && <span style={{ fontSize: 12, color: "var(--fg-tertiary)" }}>· changes save automatically</span>}
          </div>
          {locked ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--success-text, var(--success))" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Check style={{ width: 14, height: 14 }} />Attendance submitted
              </span>
              {/* Everyone sees Reopen (client, Oct 2026): teachers may use it for 7 days after the
                  class, managers any time. Past the window the API answers 403 with the reason,
                  which the page shows — hiding the button would just look like "it vanished". */}
              {onReopen && (
                <button
                  className="ss-btn"
                  type="button"
                  disabled={submitting}
                  onClick={onReopen}
                  title={canManage
                    ? "Unlock this session to correct attendance (recorded in the audit log)"
                    : "Unlock this session to correct attendance — within 7 days of the class (recorded in the audit log)"}
                >
                  {submitting ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Unlock className="ss-btn-icon" />}
                  Reopen for edits
                </button>
              )}
            </span>
          ) : (
            // Any assigned teacher can submit (client, Sep 24) and can reopen for 7 days (Oct 2026),
            // so the confirmation is a nudge rather than a point of no return.
            <button
              className="ss-btn ss-btn-primary"
              disabled={!canSubmit || submitting}
              onClick={onSubmit}
            >
              {submitting ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Check className="ss-btn-icon" />}
              {submitting ? "Submitting…" : "Submit attendance"}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

