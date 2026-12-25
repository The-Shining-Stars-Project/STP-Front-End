"use client";

import { localDateKey, localMonthKey } from "@/lib/format";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, Plus, Search, Users, X, RotateCcw, Trash2 } from "lucide-react";
import { attendanceLabel, isManagementStatus } from "@/lib/attendanceStatus";
import { eventsApi } from "@/lib/api/events";
import { useReferenceLists } from "@/lib/api/hooks";
import { ApiError, describeApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useEscapeKey } from "@/lib/useEscapeKey";
import EmptyState from "../components/EmptyState";
import ClearMarkButton from "./_clear-mark";
import { NoteButton, NoteModal, mergeNotes } from "./_components";
import { FailedMarksBar, useFailedMarks, useSavingMarks, tapClock } from "./_failed-marks";
import type {
  AttendanceNoteDto,
  AttendanceStatus,
  EventCandidateDto,
  EventCategory,
  EventRosterDto,
  EventSessionSummaryDto,
  SiteDto,
} from "@/lib/types/api";

/**
 * Productions and events — one combined register per event, drawing Stars from any programme
 * or location. Deliberately a separate panel from the class attendance view rather than a
 * variation of it: the two never share a record, and the class view's roster is derived from
 * a programme while this one is chosen by hand.
 */

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: iso(first), to: iso(last) };
}

function prettyDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short", month: "short", day: "numeric",
  });
}

const CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: "Production", label: "Production" },
  { value: "Event", label: "Event" },
];

/** A fresh register that keeps any note or mark made here while it was on its way. */
function keepingMine(fresh: EventRosterDto, current: EventRosterDto | null, newest: (recordId: string, answered: AttendanceStatus) => AttendanceStatus): EventRosterDto {
  const localNotes = new Map(current?.entries.map((e) => [e.recordId, e.notes]));
  return {
    ...fresh,
    entries: fresh.entries.map((e) => ({
      ...e, status: newest(e.recordId, e.status), notes: mergeNotes(e.notes, localNotes.get(e.recordId) ?? []),
    })),
  };
}

const OPEN_FAILED = "Couldn't open that event.";

export default function EventsPanel({ canManage }: { canManage: boolean }) {
  const { isAdmin } = useAuth();
  const sites: SiteDto[] = useReferenceLists().data?.sites ?? [];

  const [month, setMonth] = useState(() => localMonthKey());
  const [events, setEvents] = useState<EventSessionSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  // An outage must not render as "no events" — the same distinction the class view draws.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { failed, markFailed, markSaved, clearFailed } = useFailedMarks();
  // Marks still on their way to the server; Submit waits for them, and removing a star waits for theirs.
  const { sendMark, marksDone, newestMarks } = useSavingMarks();

  const [selected, setSelected] = useState<EventRosterDto | null>(null);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  /** The record whose notes are open. */
  const [noteFor, setNoteFor] = useState<string | null>(null);
  /** A star with notes whose removal is waiting for a second yes. */
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  // Only the latest month and the latest opened event may show; a slow answer for an earlier one is dropped.
  const eventsSeq = useRef(0);
  const openSeq = useRef(0);

  const loadEvents = useCallback(() => {
    const seq = ++eventsSeq.current;
    const { from, to } = monthBounds(month);
    setLoading(true);
    setLoadError(null);
    eventsApi.list(from, to)
      .then((list) => { if (seq === eventsSeq.current) setEvents(list); })
      .catch(() => { if (seq === eventsSeq.current) setLoadError("Couldn't load events — check the connection and try again."); })
      .finally(() => { if (seq === eventsSeq.current) setLoading(false); });
  }, [month]);

  // A save bumps this instead of calling loadEvents, which would load the month that was showing when
  // the button was tapped.
  const [listVersion, setListVersion] = useState(0);
  const refreshList = () => setListVersion((n) => n + 1);
  useEffect(loadEvents, [loadEvents, listVersion]);

  // The event being opened. Tapping it again keeps its number, so whichever answer comes first opens it.
  const opening = useRef<{ id: string; seq: number } | null>(null);
  function openEvent(id: string) {
    const last = opening.current?.id === id && opening.current.seq === openSeq.current ? opening.current : null;
    const seq = last?.seq ?? ++openSeq.current;
    const mine = { id, seq };
    opening.current = mine;
    setError(null);
    const newest = newestMarks();
    eventsApi.roster(id)
      .then((r) => {
        if (seq !== openSeq.current) return;
        openSeq.current++; // it is open now, so a slower answer to another tap is dropped
        setError((text) => (text === OPEN_FAILED ? null : text)); // a late failure for another event stays
        setSelected(keepingMine(r, null, newest));
      })
      .catch(() => { if (seq === openSeq.current && opening.current === mine) setError(OPEN_FAILED); });
  }

  /**
   * People can go back and open another event while something saves, so a late message names its event.
   * Gives that name once the event has been left, and nothing while it is still on screen.
   */
  function nameIfLeft({ title, date }: EventRosterDto["event"]) {
    const seq = openSeq.current;
    return () => (seq === openSeq.current ? null : `${title}, ${prettyDay(date)}`);
  }
  const showError = (event: string | null, text: string) => setError(event ? `${event}: ${text}` : text);

  /** The server's version of the open register, unless the user has since left this event. */
  async function refreshRegister(eventId: string) {
    const newest = newestMarks();
    try {
      const fresh = await eventsApi.roster(eventId);
      setSelected((s) => (s?.event.id === eventId ? keepingMine(fresh, s, newest) : s));
    } catch { /* the register stays as it was; the reason for the refresh is already on screen */ }
  }

  function mark(entry: EventRosterDto["entries"][number], status: AttendanceStatus) {
    if (!selected || entry.status === status) return;
    const { recordId } = entry;
    const eventId = selected.event.id;
    const eventName = nameIfLeft(selected.event);
    const setStatus = (to: AttendanceStatus, onlyIf?: AttendanceStatus) => setSelected((prev) => prev && {
      ...prev,
      entries: prev.entries.map((e) => (e.recordId === recordId && (!onlyIf || e.status === onlyIf) ? { ...e, status: to } : e)),
    });
    // Optimistic, matching the class view — a register is marked at speed.
    setStatus(status);
    sendMark(recordId, { from: entry.status, to: status }, () => eventsApi.updateRecord(recordId, { status, siteId: entry.siteId }), () => markSaved(recordId), (err, back) => {
      // Put back only this tap's own mark, and say which star and why.
      setStatus(back, status);
      const left = eventName();
      markFailed(recordId, left ? `${entry.participantName} (${left})` : entry.participantName, describeApiError(err, "Mark them again."));
      void refreshRegister(eventId);
    });
  }

  type EventAction = "submit" | "reopen" | "delete";
  /** The Submit, Reopen or Delete that is running, and for which event. That event's buttons wait. */
  const [running, setRunning] = useState<{ id: string; action: EventAction } | null>(null);

  /** Runs one of those. `act` returns a reason when it stopped by itself, or nothing when it worked. */
  async function runOnEvent(action: EventAction, act: (id: string) => Promise<string | void>, done: (id: string) => void) {
    if (!selected) return;
    const { id } = selected.event;
    const eventName = nameIfLeft(selected.event);
    const mine = { id, action };
    setError(null);
    setRunning(mine);
    try {
      const stopped = await act(id);
      if (stopped) { showError(eventName(), stopped); return; }
      done(id);
      refreshList();
    } catch (e) {
      showError(eventName(), describeApiError(e, `Couldn't ${action} this event.`));
    } finally {
      setRunning((r) => (r === mine ? null : r));
    }
  }

  // Reopen appears where Submit was, and the other way round, so the second half of a double-tap would undo it.
  const statusChangedAt = useRef(-Infinity);
  const justChanged = (tap: { timeStamp: number }) => tap.timeStamp - statusChangedAt.current < 500;

  /** Shows a finished Submit or Reopen at once, then reads the register again for the rest. */
  function showStatus(id: string, status: "Open" | "Submitted") {
    statusChangedAt.current = tapClock();
    setSelected((s) => (s?.event.id === id
      ? { ...s, event: { ...s.event, status }, entries: s.entries.map((e) => ({ ...e, canMark: status === "Open" })) }
      : s));
    void refreshRegister(id);
  }

  const submit = (tap: { timeStamp: number }) => !justChanged(tap) && runOnEvent("submit", async (id) => {
    const unsaved = await marksDone();
    // A mark that failed just now went back to what it was before, and that must not be locked in.
    const lost = (selected?.entries ?? []).filter((e) => unsaved.has(e.recordId)).map((e) => e.participantName);
    if (lost.length > 0) return `Not submitted. The mark for ${lost.join(", ")} didn't save. Mark ${lost.length === 1 ? "that star" : "those stars"} again, then submit.`;
    await eventsApi.submit(id);
  }, (id) => showStatus(id, "Submitted"));

  // "Hit submit too early": management can reopen, fix marks, and submit again.
  const reopen = (tap: { timeStamp: number }) => !justChanged(tap) && runOnEvent("reopen", async (id) => { await eventsApi.reopen(id); }, (id) => showStatus(id, "Open"));

  /** Is this the second half of a double-tap? The button that confirms appears where the first one was. */
  const lastRemoveTap = useRef(-Infinity);
  function isDoubleTap(e: { timeStamp: number }) {
    const quick = e.timeStamp - lastRemoveTap.current < 500;
    lastRemoveTap.current = e.timeStamp;
    return quick;
  }

  // Two-click delete for an event that should not exist. Admin only; erases its marks and notes.
  // Holds the event's id, so a first tap on one event can never confirm another.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  async function deleteEvent(tap: { timeStamp: number }) {
    if (!selected || isDoubleTap(tap)) return;
    if (confirmDelete !== selected.event.id) { setConfirmDelete(selected.event.id); return; }
    const { id } = selected.event;
    await runOnEvent("delete", async () => { await eventsApi.remove(id); }, () => setSelected((s) => (s?.event.id === id ? null : s)));
    setConfirmDelete((armed) => (armed === id ? null : armed));
  }

  /** Adds the picked stars. Throws, so the box can stay open with what was picked. */
  async function addStars(eventId: string, stars: { participantIds: string[]; siteId: string | null }) {
    const newest = newestMarks();
    const roster = await eventsApi.addParticipants(eventId, stars);
    setSelected((s) => (s?.event.id === eventId ? keepingMine(roster, s, newest) : s));
    setAdding(false);
  }

  /** Notes only: a mark that is still saving must keep showing what was tapped. */
  function takeNotes(eventId: string, notesOf: (recordId: string) => AttendanceNoteDto[] | undefined) {
    setSelected((s) => (s?.event.id === eventId
      ? { ...s, entries: s.entries.map((e) => ({ ...e, notes: mergeNotes(notesOf(e.recordId) ?? e.notes, e.notes) })) }
      : s));
  }

  const [removing, setRemoving] = useState(false);
  /** When the rows last moved up, so a tap already on its way doesn't remove the next star. */
  const rowsMovedAt = useRef(-Infinity);
  async function removeStar(tap: { timeStamp: number }, { participantId, recordId, notes }: EventRosterDto["entries"][number]) {
    if (!selected || removing || isDoubleTap(tap) || tap.timeStamp - rowsMovedAt.current < 500) return;
    // Their notes would go with them, so the first tap asks.
    if (notes.length > 0 && confirmRemove !== recordId) { setConfirmRemove(recordId); return; }
    const eventId = selected.event.id;
    const eventName = nameIfLeft(selected.event);
    setConfirmRemove(null);
    setRemoving(true);
    try {
      // "Clear, then remove" in quick succession: the API refuses a star whose clear hasn't landed.
      await marksDone(recordId);
      await eventsApi.removeParticipant(eventId, participantId, notes.length);
      setError(null);
      setSelected((s) => (s?.event.id === eventId ? { ...s, entries: s.entries.filter((e) => e.recordId !== recordId) } : s));
    } catch (e) {
      showError(eventName(), describeApiError(e, "Couldn't remove that star."));
      // A note added on another device is why the API refuses, and the next tap must ask about it.
      await refreshRegister(eventId);
    } finally {
      rowsMovedAt.current = tapClock();
      setRemoving(false);
    }
  }

  // ── roster view ─────────────────────────────────────────────────────────────
  if (selected) {
    const ev = selected.event;
    const locked = ev.status === "Submitted";
    const busy = running?.id === ev.id ? running.action : null;
    const noteEntry = selected.entries.find((e) => e.recordId === noteFor);
    const noteCount = selected.entries.reduce((n, e) => n + e.notes.length, 0);
    return (
      <>
        <FailedMarksBar failed={failed} onDismiss={clearFailed} />
        {error && <ErrorBar text={error} onClose={() => setError(null)} />}

        <button type="button" className="ss-btn" style={{ marginBottom: "var(--space-3)" }}
          onClick={() => { openSeq.current++; setSelected(null); setConfirmDelete(null); setConfirmRemove(null); clearFailed(); refreshList(); }}>
          ← All events
        </button>

        <div className="widget">
          <div className="widget-head" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <CalendarDays className="ico" style={{ color: "var(--primary)" }} />
            <h3 style={{ margin: 0 }}>{ev.title}</h3>
            <span className="ss-chip">{ev.category}</span>
            <span style={{ fontSize: 13, color: "var(--fg-tertiary)" }}>{prettyDay(ev.date)}</span>
            {ev.sites.map((s) => <span key={s.id} className="ss-chip">{s.name}</span>)}
            <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, color: "var(--fg-tertiary)" }}>
                {/* Counted from the rows, so it moves as stars are marked and cleared. */}
                {selected.entries.filter((e) => e.status !== "Unmarked").length} of {selected.entries.length} marked
              </span>
              {canManage && !locked && (
                <>
                  <button type="button" className="ss-btn" onClick={() => setAdding(true)}>
                    <Plus className="ss-btn-icon" />Add stars
                  </button>
                  <button type="button" className="ss-btn ss-btn-primary" onClick={submit} disabled={busy !== null}>
                    <Check className="ss-btn-icon" />{busy === "submit" ? "Submitting…" : "Submit"}
                  </button>
                </>
              )}
              {locked && <span className="ss-chip is-active">Submitted</span>}
              {locked && canManage && (
                <button type="button" className="ss-btn" onClick={reopen} disabled={busy !== null} title="Reopen to correct attendance, then submit again">
                  <RotateCcw className="ss-btn-icon" />Reopen
                </button>
              )}
              {isAdmin && (
                <button type="button" className="ss-btn" onClick={deleteEvent} disabled={busy !== null}
                  title="Delete this event, its attendance marks and its notes"
                  style={confirmDelete === ev.id ? { background: "var(--danger)", color: "#fff", borderColor: "var(--danger)" } : { color: "var(--danger)" }}>
                  <Trash2 className="ss-btn-icon" />{busy === "delete" ? "Deleting…" : confirmDelete !== ev.id ? "Delete event" : noteCount === 0 ? "Confirm delete" : `Confirm delete (and ${noteCount} note${noteCount === 1 ? "" : "s"})`}
                </button>
              )}
            </span>
          </div>

          <div className="widget-body">
            <p style={{ fontSize: 12, color: "var(--fg-tertiary)", marginBottom: "var(--space-3)" }}>
              Tracked separately — not counted in class attendance %.
            </p>

            {selected.entries.length === 0 ? (
              <div style={{ padding: "24px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>
                No stars added yet — use <strong>Add stars</strong> to pull from any location.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {selected.entries.map((e) => (
                  <div key={e.recordId} data-mark-row
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", border: "0.5px solid var(--border)", borderRadius: "var(--r-md)", background: "var(--surface)", flexWrap: "wrap" }}>
                    <span className="ss-avatar teacher sm">{e.participantInitials}</span>
                    <span data-mark-name tabIndex={-1} style={{ fontSize: "var(--fs-body)" }}>{e.participantName}</span>
                    <span className="ss-chip">{e.programName}</span>
                    {e.siteName && <span style={{ fontSize: 12, color: "var(--fg-tertiary)" }}>{e.siteName}</span>}

                    {/* Wraps: on a phone the last buttons (Clear, remove) were cut off by the card's edge. */}
                    <span style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 6, alignItems: "center" }}>
                      {(["Present", "Absent", "Rescheduled", "NotScheduled"] as const)
                        .filter((st) => canManage || !isManagementStatus(st))
                        .map((st) => (
                        <button key={st} type="button"
                          disabled={locked || !e.canMark}
                          onClick={() => mark(e, st)}
                          aria-label={`${attendanceLabel(st)}: ${e.participantName}`}
                          aria-pressed={e.status === st}
                          className={`ss-chip${e.status === st ? " is-active" : ""}`}
                          title={isManagementStatus(st) ? "Counts as marked; left out of attendance rates" : undefined}
                          style={{ cursor: locked || !e.canMark ? "not-allowed" : "pointer", opacity: locked || !e.canMark ? 0.5 : 1 }}>
                          {attendanceLabel(st)}
                        </button>
                      ))}
                      {!canManage && isManagementStatus(e.status) && (
                        <span className="ss-chip is-active" title="Set by a coordinator or admin">{attendanceLabel(e.status)}</span>
                      )}
                      {canManage && !locked && e.canMark && (
                        <ClearMarkButton starName={e.participantName} status={e.status} onClear={() => mark(e, "Unmarked")} />
                      )}
                      {/* Not tied to Submit, as in class attendance: people remember things later. */}
                      <NoteButton count={e.notes.length} starName={e.participantName} onClick={() => setNoteFor(e.recordId)} />
                      {canManage && !locked && confirmRemove === e.recordId && (
                        <>
                          <button type="button" className="ss-btn" style={{ background: "var(--danger)", color: "#fff", borderColor: "var(--danger)" }}
                            onClick={(tap) => removeStar(tap, e)}>
                            <Trash2 className="ss-btn-icon" />Remove and delete {e.notes.length === 1 ? "the note" : `${e.notes.length} notes`}
                          </button>
                          <button type="button" className="ss-btn" autoFocus onClick={(tap) => {
                            if (isDoubleTap(tap)) return;
                            // This button is about to go; keep the keyboard on this star's row.
                            tap.currentTarget.closest("[data-mark-row]")?.querySelector<HTMLElement>("[data-mark-name]")?.focus();
                            setConfirmRemove(null);
                          }}>Keep</button>
                        </>
                      )}
                      {canManage && !locked && confirmRemove !== e.recordId && (
                        <button type="button"
                          onClick={(tap) => removeStar(tap, e)}
                          disabled={removing || e.status !== "Unmarked"}
                          title={e.status !== "Unmarked"
                            ? "Clear their mark before removing them."
                            : `Remove ${e.participantName} from this event`}
                          aria-label={`Remove ${e.participantName}`}
                          style={{ border: "none", background: "none", cursor: removing || e.status !== "Unmarked" ? "not-allowed" : "pointer", color: "var(--fg-tertiary)", opacity: removing || e.status !== "Unmarked" ? 0.35 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, marginRight: -8 }}>
                          <X style={{ width: 14, height: 14 }} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {noteEntry && (
          <EventNoteBox
            eventId={ev.id}
            entry={noteEntry}
            dateLabel={`${ev.title} · ${prettyDay(ev.date)}`}
            onNotes={(notesOf) => takeNotes(ev.id, notesOf)}
            onClose={() => setNoteFor(null)}
          />
        )}

        {adding && (
          <AddStarsModal
            eventId={ev.id}
            sites={ev.sites}
            onClose={() => setAdding(false)}
            onAdd={(stars) => addStars(ev.id, stars)}
            onError={(msg) => setError(msg)}
          />
        )}
      </>
    );
  }

  // ── list view ───────────────────────────────────────────────────────────────
  return (
    <>
      {/* A mark can still be saving when they come back here. */}
      <FailedMarksBar failed={failed} onDismiss={clearFailed} />
      {error && <ErrorBar text={error} onClose={() => setError(null)} />}

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: "var(--space-3)", flexWrap: "wrap" }}>
        <input type="month" value={month} onChange={(e) => { openSeq.current++; setMonth(e.target.value); }}
          aria-label="Month"
          style={{ border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)", padding: "6px 8px", fontSize: 12, color: "var(--fg)", background: "var(--surface)", outline: "none" }} />
        {canManage && (
          <button type="button" className="ss-btn ss-btn-primary" style={{ marginLeft: "auto" }} onClick={() => { openSeq.current++; setCreating(true); }}>
            <Plus className="ss-btn-icon" />New event
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ padding: "24px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>Loading…</div>
      ) : loadError ? (
        <div style={{ padding: "24px 0", textAlign: "center", color: "var(--danger-text, var(--danger))", fontSize: 13 }}>{loadError}</div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No productions or events this month"
          description={canManage
            ? "Create one to take a combined register across locations."
            : "Nothing scheduled for this month."}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {events.map((e) => (
            <button key={e.id} type="button" onClick={() => openEvent(e.id)}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", border: "0.5px solid var(--border)", borderRadius: "var(--r-md)", background: "var(--surface)", cursor: "pointer", textAlign: "left", flexWrap: "wrap", font: "inherit", color: "var(--fg)" }}>
              <span className="ss-chip">{e.category}</span>
              <span style={{ fontSize: "var(--fs-body)", fontWeight: "var(--w-medium)" }}>{e.title}</span>
              <span style={{ fontSize: 13, color: "var(--fg-tertiary)" }}>{prettyDay(e.date)}</span>
              {e.venue && <span style={{ fontSize: 12, color: "var(--fg-tertiary)" }}>{e.venue}</span>}
              {e.sites.map((s) => <span key={s.id} className="ss-chip">{s.name}</span>)}
              <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--fg-tertiary)" }}>
                <Users style={{ width: 13, height: 13 }} />
                {e.markedCount} / {e.totalCount}
                {e.status === "Submitted" && <span className="ss-chip is-active">Submitted</span>}
              </span>
            </button>
          ))}
        </div>
      )}

      {creating && (
        <EventFormModal
          sites={sites}
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); refreshList(); }}
          onError={(msg) => setError(msg)}
        />
      )}
    </>
  );
}

/**
 * The class note box, for one star at an event. Mounted when it opens, so the text starts empty and
 * the notes are checked again: someone may have added one on another device.
 */
function EventNoteBox({ eventId, entry, dateLabel, onNotes, onClose }: {
  eventId: string;
  entry: EventRosterDto["entries"][number];
  dateLabel: string;
  onNotes: (notesOf: (recordId: string) => AttendanceNoteDto[] | undefined) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [type, setType] = useState<AttendanceNoteDto["noteType"]>("observation");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const latest = useRef(onNotes);
  useEffect(() => { latest.current = onNotes; });
  useEffect(() => {
    let open = true;
    eventsApi.roster(eventId)
      .then((r) => {
        const fresh = new Map(r.entries.map((e) => [e.recordId, e.notes]));
        if (open) latest.current((id) => fresh.get(id));
      })
      .catch((e) => { if (open) setError(describeApiError(e, "Couldn't check for newer notes. Showing the notes from when this event was opened.")); })
      .finally(() => { if (open) setChecking(false); });
    return () => { open = false; };
  }, [eventId]);

  async function save() {
    if (!text.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const note = await eventsApi.addNote(entry.recordId, { content: text.trim(), noteType: type });
      onNotes((id) => (id === entry.recordId ? [...entry.notes.filter((n) => n.id !== note.id), note] : undefined));
      onClose();
    } catch (e) {
      setError(describeApiError(e, "Couldn't save the note. Your text is still here; try again."));
      setSaving(false);
    }
  }

  return (
    <NoteModal
      entry={{ displayName: entry.participantName, notes: entry.notes }}
      dateLabel={dateLabel}
      noteText={text}
      setNoteText={setText}
      noteType={type}
      setNoteType={setType}
      saving={saving}
      refreshing={checking}
      error={error}
      onClose={onClose}
      onSave={save}
    />
  );
}

function ErrorBar({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: "var(--space-4)", padding: "9px 12px", borderRadius: "var(--r-md)", fontSize: 13, background: "var(--danger-fill)", color: "var(--danger-text)", border: "0.5px solid var(--danger-border)" }}>
      <X style={{ width: 14, height: 14 }} />
      {text}
      <button type="button" onClick={onClose} aria-label="Dismiss"
        style={{ marginLeft: "auto", border: "none", background: "none", cursor: "pointer", color: "inherit", display: "inline-flex" }}>
        <X style={{ width: 13, height: 13 }} />
      </button>
    </div>
  );
}

function EventFormModal({
  sites, onClose, onCreated, onError,
}: {
  sites: SiteDto[];
  onClose: () => void;
  onCreated: () => void;
  onError: (msg: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<EventCategory>("Production");
  // Local day, not toISOString(): in the evening (Pacific) the UTC date is already tomorrow.
  const [date, setDate] = useState(() => localDateKey());
  const [venue, setVenue] = useState("");
  const [siteIds, setSiteIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  useEscapeKey(onClose, !saving);

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await eventsApi.create({
        title: title.trim(), category, date,
        venue: venue.trim() || null, siteIds: [...siteIds],
      });
      onCreated();
    } catch (e) {
      onError(e instanceof ApiError && e.detail ? e.detail : "Couldn't create that event.");
      setSaving(false);
    }
  }

  return (
    <Modal label="New production or event" onClose={onClose} saving={saving}>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)", padding: "var(--space-4)" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="ss-label">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spring Showcase"
            style={inputStyle} autoFocus />
        </label>

        <div>
          <div className="ss-label" style={{ marginBottom: 4 }}>Type</div>
          <div style={{ display: "flex", gap: 6 }}>
            {CATEGORIES.map((c) => (
              <button key={c.value} type="button" className={`ss-chip${category === c.value ? " is-active" : ""}`}
                style={{ cursor: "pointer" }} onClick={() => setCategory(c.value)}>{c.label}</button>
            ))}
          </div>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="ss-label">Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="ss-label">Venue</span>
          <input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Main Stage" style={inputStyle} />
        </label>

        <div>
          <div className="ss-label" style={{ marginBottom: 4 }}>Locations taking part</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {sites.map((s) => {
              const on = siteIds.has(s.id);
              return (
                <button key={s.id} type="button" className={`ss-chip${on ? " is-active" : ""}`} style={{ cursor: "pointer" }}
                  aria-pressed={on}
                  onClick={() => setSiteIds((prev) => {
                    const n = new Set(prev); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n;
                  })}>
                  {s.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)" }}>
        <button type="button" className="ss-btn" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" className="ss-btn ss-btn-primary" onClick={save} disabled={saving || !title.trim()}>
          {saving ? "Creating…" : "Create event"}
        </button>
      </div>
    </Modal>
  );
}

function AddStarsModal({
  eventId, sites, onClose, onAdd, onError,
}: {
  eventId: string;
  sites: { id: string; name: string }[];
  onClose: () => void;
  onAdd: (stars: { participantIds: string[]; siteId: string | null }) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [candidates, setCandidates] = useState<EventCandidateDto[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [siteId, setSiteId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  useEscapeKey(onClose, !saving);

  useEffect(() => {
    eventsApi.candidates(eventId).then(setCandidates).catch(() => setCandidates([]));
  }, [eventId]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((c) => !q || c.displayName.toLowerCase().includes(q) || c.fullName.toLowerCase().includes(q) || c.programName.toLowerCase().includes(q));
  }, [candidates, query]);

  async function save() {
    if (picked.size === 0) return;
    setSaving(true);
    try {
      await onAdd({ participantIds: [...picked], siteId: siteId || null });
    } catch (e) {
      onError(e instanceof ApiError && e.detail ? e.detail : "Couldn't add those stars.");
      setSaving(false);
    }
  }

  return (
    <Modal label="Add stars to this event" onClose={onClose} saving={saving}>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "var(--space-4)", minHeight: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)", padding: "6px 10px" }}>
          <Search style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search any programme…"
            aria-label="Search stars"
            style={{ border: "none", outline: "none", background: "transparent", fontSize: 13, color: "var(--fg)", width: "100%" }} autoFocus />
        </div>

        {sites.length > 0 && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--fg-tertiary)" }}>
            Performing with
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} style={{ ...inputStyle, padding: "4px 8px", fontSize: 12 }}>
              <option value="">— no location —</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}

        <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          {shown.map((c) => {
            const on = picked.has(c.participantId);
            return (
              <button key={c.participantId} type="button"
                disabled={c.alreadyAdded}
                aria-pressed={on}
                onClick={() => setPicked((prev) => {
                  const n = new Set(prev); n.has(c.participantId) ? n.delete(c.participantId) : n.add(c.participantId); return n;
                })}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: "var(--r-md)", border: `0.5px solid ${on ? "var(--primary)" : "var(--border)"}`, background: on ? "var(--primary-fill)" : "var(--surface)", cursor: c.alreadyAdded ? "not-allowed" : "pointer", opacity: c.alreadyAdded ? 0.45 : 1, font: "inherit", color: "var(--fg)", textAlign: "left" }}>
                <span className="ss-avatar teacher sm">{c.initials}</span>
                <span style={{ fontSize: "var(--fs-body)" }}>{c.displayName}</span>
                <span className="ss-chip">{c.programName}</span>
                {c.alreadyAdded && <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--fg-tertiary)" }}>already added</span>}
                {on && !c.alreadyAdded && <Check style={{ marginLeft: "auto", width: 14, height: 14, color: "var(--primary)" }} />}
              </button>
            );
          })}
          {shown.length === 0 && (
            <div style={{ padding: "16px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>No stars match.</div>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)" }}>
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--fg-tertiary)" }}>
          {picked.size} selected
        </span>
        <button type="button" className="ss-btn" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" className="ss-btn ss-btn-primary" onClick={save} disabled={saving || picked.size === 0}>
          {saving ? "Adding…" : `Add ${picked.size || ""}`.trim()}
        </button>
      </div>
    </Modal>
  );
}

/** `saving` keeps the box open until the save is answered, so a late answer can't land on another screen. */
function Modal({ label, onClose, saving, children }: { label: string; onClose: () => void; saving: boolean; children: React.ReactNode }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(43,42,38,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: "var(--space-4)" }}
     >
      <div role="dialog" aria-modal="true" aria-label={label}
        style={{ background: "var(--surface)", borderRadius: "var(--r-lg)", width: "min(520px, 100%)", display: "flex", flexDirection: "column", border: "0.5px solid var(--border-hover)", maxHeight: "90vh" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "var(--space-3) var(--space-4)", borderBottom: "0.5px solid var(--border)" }}>
          <h3 style={{ margin: 0, fontSize: "var(--fs-h3)", fontWeight: "var(--w-medium)" }}>{label}</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close"
            style={{ marginLeft: "auto", border: "none", background: "none", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.45 : 1, color: "var(--fg-secondary)", display: "inline-flex" }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)",
  padding: "7px 10px", fontSize: 13, color: "var(--fg)", background: "var(--surface)", outline: "none",
};
