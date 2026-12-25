"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  X,
  CalendarDays,
  AlertTriangle,
} from "lucide-react";
import { attendanceApi } from "@/lib/api/attendance";
import { usePrograms } from "@/lib/api/hooks";
import { ApiError, describeApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useEscapeKey } from "@/lib/useEscapeKey";
import type {
  ScheduledSessionDto,
  SessionRosterDto,
  AttendanceStatus,
  ProgramSummaryDto,
} from "@/lib/types/api";
import {
  SessionCard,
  NoClassList,
  AdHocStarter,
  RosterView,
  NoteModal,
  mergeNotes,
  type Filter,
  notExpected,
  todayStr,
  prettyDate,
} from "./_components";
import EmptyState from "../components/EmptyState";
import EventsPanel from "./_events";
import { FailedMarksBar, useFailedMarks, useSavingMarks, tapClock } from "./_failed-marks";

const OPEN_FAILED = "Couldn't open that session. Try again.";

export default function AttendancePage() {
  const { isAdmin, canManage } = useAuth();

  // Classes and events are two different registers, not two views of one — event attendance
  // is tracked separately and never counts toward class attendance %.
  const [tab, setTab] = useState<"classes" | "events">("classes");

  const [date, setDate] = useState<string>(todayStr());
  const [cards, setCards] = useState<ScheduledSessionDto[]>([]);
  const [loadingCards, setLoadingCards] = useState(true);
  // Distinguish "backend unreachable" from "no sessions today" (#35) — for an
  // attendance tool, rendering an outage as an empty state is an operational hazard.
  const [cardsError, setCardsError] = useState<string | null>(null);

  const [selected, setSelected] = useState<SessionRosterDto | null>(null);
  const [loadingRoster, setLoadingRoster] = useState(false);

  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { failed, markFailed, markSaved, clearFailed } = useFailedMarks();
  // Marks still on their way to the server; Submit waits for them.
  const { sendMark, marksDone, newestMarks, savingMarks } = useSavingMarks();

  // note modal
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<"observation" | "concern">("observation");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [refreshingNotes, setRefreshingNotes] = useState(false);
  // Only the latest note-box refetch may update its spinner and error.
  const noteRefreshSeq = useRef(0);
  // Only the latest class list and the latest opened class may show: typing a date asks for several
  // days on the way, and a slow answer for one of those must not replace the day that was picked.
  const cardsSeq = useRef(0);
  const openSeq = useRef(0);
  // The class being opened, and the newest request for it. `newest` was read before the request was sent.
  const opening = useRef<{ key: string; seq: number; at: number; newest: ReturnType<typeof newestMarks>; request: Promise<SessionRosterDto> } | null>(null);

  // submit
  /** The class a Submit or Reopen is running for. Another class opened meanwhile has its own buttons. */
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  // Escape closes the note modal (#41)
  useEscapeKey(() => setNoteFor(null), noteFor !== null && !savingNote);

  // ad-hoc
  // Cached + shared via React Query (#34).
  const programs: ProgramSummaryDto[] = usePrograms().data ?? [];
  const [adhocId, setAdhocId] = useState<string>("");
  const [adhocOpen, setAdhocOpen] = useState(false);

  const loadCards = useCallback((d: string) => {
    const seq = ++cardsSeq.current;
    setLoadingCards(true);
    setCardsError(null);
    attendanceApi.getScheduled(d)
      .then((c) => { if (seq === cardsSeq.current) setCards(c); })
      .catch((e: unknown) => {
        if (seq !== cardsSeq.current) return;
        setCards([]);
        setCardsError(e instanceof ApiError && e.detail ? e.detail : "Couldn't load sessions — the server may be unreachable.");
      })
      .finally(() => { if (seq === cardsSeq.current) setLoadingCards(false); });
  }, []);

  // Goes up when a Submit or Reopen finishes after its class was left: the list on screen was read before it.
  const [cardsVersion, setCardsVersion] = useState(0);
  useEffect(() => { loadCards(date); }, [date, loadCards, cardsVersion]);

  function changeDate(d: string) {
    openSeq.current++; // a class still opening belongs to the day being left
    setLoadingRoster(false);
    setSelected(null);
    setError(null);
    clearFailed();
    setAdhocOpen(false);
    setDate(d);
  }

  async function openSession(programId: string) {
    // Tapping the class that is already opening keeps its number, so whichever answer comes first opens it.
    const key = `${programId}|${date}`;
    const last = opening.current?.key === key && opening.current.seq === openSeq.current ? opening.current : null;
    const seq = last?.seq ?? ++openSeq.current;
    setError(null);
    clearFailed();
    setLoadingRoster(true);
    setFilter("all");
    setQuery("");
    // A double-tap shares one request: two at once would both try to create the class, and the one that
    // lost came back as an error. A later tap is somebody trying again, so it sends its own.
    // POST: opening a session is a write (creates it if needed) — see #23.
    const at = tapClock();
    const mine = last && at - last.at < 2000 ? last
      : { key, seq, at, newest: newestMarks(), request: attendanceApi.openProgramSession(programId, date) };
    opening.current = mine;
    try {
      const roster = await mine.request;
      if (seq !== openSeq.current) return;
      openSeq.current++; // it is open now, so a slower answer to another tap is dropped
      setError((text) => (text === OPEN_FAILED ? null : text)); // a late Submit failure for another class stays
      setLoadingRoster(false);
      setSelected({ ...roster, entries: roster.entries.map((e) => ({ ...e, status: mine.newest(e.recordId, e.status) })) });
    } catch (e) {
      if (seq !== openSeq.current || opening.current !== mine) return;
      opening.current = null;
      setLoadingRoster(false);
      if (e instanceof ApiError && e.status === 403) {
        setError("You're not assigned to that program.");
      } else {
        setError(OPEN_FAILED);
      }
    }
  }

  function backToList() {
    openSeq.current++; // so a Submit or Reopen still on its way knows this class has been left
    setSelected(null);
    setError(null);
    clearFailed();
    loadCards(date); // refresh counts/status
  }

  // Re-reads the open roster (GET — never creates). Throws so each caller decides what to show.
  // "notes" takes just the notes and keeps local statuses, so a mark that is still saving
  // can't flip back to the server's older value. "submit" is a POST, which also turns an automatic
  // Not scheduled into a blank when the star's days have changed since.
  const refreshSelected = useCallback(async (reason: "marks" | "notes" | "submit" = "marks") => {
    if (!selected) return null;
    const newest = newestMarks();
    const roster = await (reason === "submit" ? attendanceApi.recheckBeforeSubmit : attendanceApi.getProgramSession)(selected.programId, date);
    setSelected((s) => {
      // A late response must not reopen a roster the user has since left.
      if (!s || s.sessionId !== roster.sessionId) return s;
      if (reason === "notes") {
        const serverNotes = new Map(roster.entries.map((e) => [e.recordId, e.notes]));
        return {
          ...s,
          entries: s.entries.map((e) => {
            const server = serverNotes.get(e.recordId);
            return server ? { ...e, notes: mergeNotes(server, e.notes) } : e;
          }),
        };
      }
      const localNotes = new Map(s.entries.map((e) => [e.recordId, e.notes]));
      return {
        ...roster,
        entries: roster.entries.map((e) => ({
          ...e, status: newest(e.recordId, e.status), notes: mergeNotes(e.notes, localNotes.get(e.recordId) ?? []),
        })),
      };
    });
    return roster;
  }, [selected, date, newestMarks]);

  function mark(recordId: string, target: AttendanceStatus) {
    if (!selected || selected.status === "submitted") return;
    const entry = selected.entries.find((e) => e.recordId === recordId);
    if (!entry) return;
    const prev = entry.status;
    // Tapping the selected status no longer clears it to Unmarked: on an iPad a double-tap on
    // Present read as "it didn't take" (client, Sep 2026). A second tap is simply a no-op;
    // managers clear a mark with its own button (ClearMarkButton).
    if (prev === target) return;
    const next: AttendanceStatus = target;

    setSelected((s) =>
      s ? { ...s, entries: s.entries.map((e) => (e.recordId === recordId ? { ...e, status: next } : e)) } : s
    );
    const seq = openSeq.current;
    sendMark(recordId, { from: prev, to: next }, () => attendanceApi.updateRecord(recordId, { status: next }), () => markSaved(recordId), (e, back) => {
      // Put back only this tap's own mark.
      setSelected((s) =>
        s ? { ...s, entries: s.entries.map((en) => (en.recordId === recordId && en.status === next ? { ...en, status: back } : en)) } : s
      );
      const conflict = e instanceof ApiError && e.status === 409;
      // Say which star and why, or it looks like the button did nothing. 409 = submitted-and-locked
      // or an edit collision (#26); the API's message says which. Once they have moved on, say which class too.
      const who = seq === openSeq.current ? entry.displayName : `${entry.displayName} (${selected.programName}, ${prettyDate(date)})`;
      markFailed(recordId, who, describeApiError(e, conflict ? "This session was submitted and is now locked." : "Mark them again."));
      // The message above is what matters; a failed refresh leaves the roster as it was.
      if (conflict) refreshSelected().catch(() => {});
    });
  }

  function openNote(recordId: string) {
    setNoteText("");
    setNoteType("observation");
    setNoteError(null);
    setNoteFor(recordId);
    // The roster is a one-shot load, so a note saved from another login since then wouldn't
    // show here (client, Oct 2026). Refetch whenever the note box opens.
    const seq = ++noteRefreshSeq.current;
    setRefreshingNotes(true);
    refreshSelected("notes")
      .catch((e: unknown) => {
        if (seq === noteRefreshSeq.current)
          setNoteError(describeApiError(e, "Couldn't check for newer notes. Showing the notes from when this session was opened."));
      })
      .finally(() => { if (seq === noteRefreshSeq.current) setRefreshingNotes(false); });
  }

  async function saveNote() {
    if (!noteFor || !noteText.trim()) return;
    setSavingNote(true);
    setNoteError(null);
    try {
      const created = await attendanceApi.addNote(noteFor, { content: noteText.trim(), noteType });
      // Deduped by id: the refetch openNote starts can land after this POST committed and
      // already carry the new note, which would otherwise show twice ("Notes (2)" for one).
      setSelected((s) =>
        s ? { ...s, entries: s.entries.map((e) => (e.recordId === noteFor ? { ...e, notes: mergeNotes(e.notes, [created]) } : e)) } : s
      );
      setNoteFor(null);
    } catch (e) {
      // Keep the modal open with the text intact so nothing typed is lost.
      setNoteError(describeApiError(e, "Couldn't save the note. Your text is still here; try again."));
    } finally {
      setSavingNote(false);
    }
  }

  /**
   * The error line for a Submit or Reopen that is still on its way. Once they have moved on to another
   * class or day, a failure has to name the class it is about, and a success only refreshes the list.
   */
  function reportFor({ programName }: SessionRosterDto, whatFailed: string) {
    const seq = openSeq.current;
    return (text: string | null, prefix = "") => {
      if (seq === openSeq.current) setError(text && prefix + text);
      else if (text) setError(`${programName}, ${prettyDate(date)} ${whatFailed}. ${text}`);
      else setCardsVersion((n) => n + 1);
    };
  }

  /** Ends the wait on one class's buttons, unless another class has started one since. */
  const doneSubmitting = (sessionId: string) => setSubmittingId((id) => (id === sessionId ? null : id));

  // Any assigned teacher can submit, and can reopen within 7 days (client, Oct 2026); after
  // that a coordinator or admin has to.
  async function submit() {
    if (!selected) return;
    if (!window.confirm(
      `Submit attendance for ${selected.programName}, ${prettyDate(date)}? Marks lock after submitting. You can reopen it within 7 days; after that, ask a coordinator.`
    )) return;
    const say = reportFor(selected, "was not submitted");
    setSubmittingId(selected.sessionId);
    try {
      // Read the roster again first: a coordinator may have cleared a mark from another device since
      // this page loaded, and submitting would lock that star in with no mark.
      const unsaved = await marksDone();
      // A mark that failed just now went back to what it was before, and that must not be locked in.
      const lost = selected.entries.filter((e) => unsaved.has(e.recordId)).map((e) => e.displayName);
      if (lost.length > 0) {
        say(`The mark for ${lost.join(", ")} didn't save. Mark ${lost.length === 1 ? "that star" : "those stars"} again, then submit.`, "Not submitted. ");
        return;
      }
      const blank = (await refreshSelected("submit"))?.entries.filter((e) => e.status === "Unmarked") ?? [];
      if (blank.length > 0) {
        say(`${blank.map((e) => e.displayName).join(", ")} ${blank.length === 1 ? "has" : "have"} no mark. Mark ${blank.length === 1 ? "that star" : "those stars"}, then submit.`, "Not submitted: ");
        return;
      }
      await attendanceApi.submitSession(selected.sessionId);
      setSelected((s) => (s?.sessionId === selected.sessionId ? { ...s, status: "submitted" } : s));
      say(null);
    } catch (e) {
      say(describeApiError(e, "Couldn't submit attendance. Try again."));
    } finally {
      doneSubmitting(selected.sessionId);
    }
  }

  // Managers any time; assigned teachers within Attendance:TeacherReopenDays (7) of the class.
  // Every unlock is audited server-side (attendance.session.reopen), and every mark that
  // follows is audited as usual — attendance drives funding.
  async function reopen() {
    if (!selected) return;
    if (!window.confirm("Reopen this session for edits? The change is recorded in the audit log.")) return;
    const say = reportFor(selected, "was not reopened");
    setSubmittingId(selected.sessionId);
    try {
      await attendanceApi.reopenSession(selected.sessionId);
      setSelected((s) => (s?.sessionId === selected.sessionId ? { ...s, status: "open", submittedAt: null } : s));
      say(null);
    } catch (e) {
      // A 403 with a message is the teacher window ("more than 7 days old — ask a coordinator")
      // and describeApiError shows it as-is. A bare 403 is program scope: the caller isn't
      // assigned to this program.
      say(
        e instanceof ApiError && e.status === 403 && !e.detail
          ? "Only staff assigned to this program can reopen this session."
          : describeApiError(e, "Couldn't reopen the session. Try again.")
      );
    } finally {
      doneSubmitting(selected.sessionId);
    }
  }

  // ── derived ───────────────────────────────────────────────────────────────
  const entries = selected?.entries ?? [];
  // Stars whose day it isn't are left out of the counts, like on the class card. One who comes anyway
  // gets a mark and counts.
  const expected = entries.filter((e) => !notExpected(e));
  const total = expected.length;
  const present = entries.filter((e) => e.status === "Present").length;
  const absent = entries.filter((e) => e.status === "Absent").length;
  const rescheduled = entries.filter((e) => e.status === "Rescheduled").length;
  const notScheduled = expected.filter((e) => e.status === "NotScheduled").length;
  const marked = expected.filter((e) => e.status !== "Unmarked").length;
  const locked = selected?.status === "submitted";

  const visibleEntries = useMemo(
    () =>
      entries.filter((e) => {
        if (filter === "present" && e.status !== "Present") return false;
        if (filter === "absent" && e.status !== "Absent") return false;
        if (filter === "rescheduled" && e.status !== "Rescheduled") return false;
        if (filter === "not scheduled" && e.status !== "NotScheduled") return false;
        if (filter === "unmarked" && e.status !== "Unmarked") return false;
        if (query) {
          const q = query.toLowerCase().trim();
          if (!e.displayName.toLowerCase().includes(q) && !e.fullName.toLowerCase().includes(q)) return false;
        }
        return true;
      }),
    [entries, filter, query]
  );

  const noteEntry = noteFor ? entries.find((e) => e.recordId === noteFor) ?? null : null;

  // programs available for an ad-hoc session (those not already shown as cards today)
  // A closed day is only a line under the cards, until somebody takes attendance on it anyway.
  const noClass = cards.filter((c) => c.closedReason && c.status === "not-started");
  const classCards = cards.filter((c) => !noClass.includes(c));
  const cardProgramIds = useMemo(() => new Set(cards.map((c) => c.programId)), [cards]);
  const adhocOptions = useMemo(
    () => programs.filter((p) => !cardProgramIds.has(p.id)),
    [programs, cardProgramIds]
  );

  const th: React.CSSProperties = {
    textAlign: "left", padding: "9px 16px", fontSize: 11, fontWeight: 500,
    textTransform: "uppercase", letterSpacing: ".04em", color: "var(--fg-tertiary)", whiteSpace: "nowrap",
  };

  return (
    <>
      <div className="adm-main">
        <div className="adm-topbar">
          <div className="titles">
            <h1>Attendance</h1>
            <span className="date">{prettyDate(date)}</span>
          </div>
          <div className="right">
            <div
              style={{
                display: "flex", alignItems: "center", gap: 6,
                border: "0.5px solid var(--border-hover)", borderRadius: 8,
                padding: "5px 10px", background: "var(--surface)",
              }}
            >
              <CalendarDays style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />
              <input
                type="date"
                value={date}
                onChange={(e) => changeDate(e.target.value || todayStr())}
                style={{ border: "none", outline: "none", fontSize: 13, background: "transparent", color: "var(--fg)" }}
              />
            </div>
          </div>
        </div>

        <div className="adm-content">
          <div role="tablist" aria-label="Attendance type"
            style={{ display: "flex", gap: 6, marginBottom: "var(--space-4)" }}>
            {([["classes", "Classes"], ["events", "Productions & Events"]] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key}
                className={`ss-chip${tab === key ? " is-active" : ""}`}
                style={{ cursor: "pointer" }}
                onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>

          {tab === "events" ? (
            <EventsPanel canManage={canManage} />
          ) : (
          <>
          <FailedMarksBar failed={failed} onDismiss={clearFailed} />
          {error && (
            <div
              role="alert"
              style={{
                display: "flex", alignItems: "center", gap: 8, marginBottom: "var(--space-4)",
                padding: "9px 12px", borderRadius: "var(--r-md)", fontSize: 13,
                background: "var(--danger-fill)", color: "var(--danger-text)",
                border: "0.5px solid var(--danger-border)",
              }}
            >
              <X style={{ width: 14, height: 14 }} />
              {error}
            </div>
          )}

          {selected ? (
            // ── ROSTER VIEW ──────────────────────────────────────────────────
            <RosterView
              rescheduled={rescheduled} notScheduled={notScheduled} canManage={canManage}
              selected={selected}
              locked={locked}
              total={total}
              present={present}
              absent={absent}
              marked={marked}
              filter={filter}
              setFilter={setFilter}
              query={query}
              setQuery={setQuery}
              visibleEntries={visibleEntries}
              loadingRoster={loadingRoster}
              onBack={backToList}
              onMark={mark}
              onOpenNote={openNote}
              onSubmit={submit}
              onReopen={reopen}
              submitting={submittingId === selected.sessionId}
              savingMarks={savingMarks}
              th={th}
            />
          ) : (
            // ── LANDING: SESSION CARDS ───────────────────────────────────────
            <>
              <div style={{ marginBottom: "var(--space-4)", display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                  {isAdmin ? "Sessions" : "Your sessions"} for this day
                </h3>
                <span className="ss-meta">
                  {loadingRoster ? "Opening…" : `${classCards.length} session${classCards.length !== 1 ? "s" : ""}`}
                </span>
              </div>

              {loadingCards ? (
                <div style={{ padding: "40px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>
                  Loading sessions…
                </div>
              ) : cardsError ? (
                <EmptyState
                  icon={AlertTriangle}
                  tone="danger"
                  title="Couldn't load sessions"
                  description={cardsError}
                  action={
                    <button className="ss-btn ss-btn-primary" onClick={() => loadCards(date)}>
                      Retry
                    </button>
                  }
                />
              ) : (
                <>
                  {classCards.length > 0 ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                        gap: "var(--space-4)",
                      }}
                    >
                      {classCards.map((c) => (
                        <SessionCard key={c.programId} card={c} onOpen={() => openSession(c.programId)} />
                      ))}
                    </div>
                  ) : noClass.length > 0 ? null : (
                    <EmptyState
                      icon={CalendarDays}
                      title="No sessions scheduled"
                      description="No programs meet on this day. Pick another date, or start an ad-hoc session below."
                    />
                  )}

                  {noClass.length > 0 && (
                    <NoClassList cards={noClass} spaced={classCards.length > 0} busy={loadingRoster} onOpen={openSession} />
                  )}

                  {/* ad-hoc */}
                  <AdHocStarter
                    open={adhocOpen}
                    setOpen={setAdhocOpen}
                    options={adhocOptions}
                    value={adhocId}
                    setValue={setAdhocId}
                    onStart={() => { if (adhocId) openSession(adhocId); }}
                  />
                </>
              )}
            </>
          )}
          </>
          )}
        </div>
      </div>

      {/* note modal */}
      {noteEntry ? (
        <NoteModal
          entry={noteEntry}
          dateLabel={`${prettyDate(date)} · ${noteEntry.programName}`}
          noteText={noteText}
          setNoteText={setNoteText}
          noteType={noteType}
          setNoteType={setNoteType}
          saving={savingNote}
          refreshing={refreshingNotes}
          error={noteError}
          onClose={() => setNoteFor(null)}
          onSave={saveNote}
        />
      ) : null}
    </>
  );
}

