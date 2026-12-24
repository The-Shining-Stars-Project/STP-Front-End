"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Download, Search } from "lucide-react";
import DateRangePicker from "../components/DateRangePicker";
import ProgramPills from "../components/ProgramPills";
import LoadError from "@/app/components/LoadError";
import { describeApiError } from "@/lib/api/client";
import { usePrograms, useReports } from "@/lib/api/hooks";
import { participantsApi } from "@/lib/api/participants";
import { fullDate, presetRange, rangeSlug, rangeText } from "@/lib/dateRange";
import { localDateKey } from "@/lib/format";
import { STAR_STATUS_LABELS } from "@/lib/starStatus";
import { KIND_LABELS, type ReportKind } from "@/lib/starReport";
import Overview from "./_overview";
import { AbsencesTable, LocationsTable, StarsTable } from "./_tables";
import StarReportTab from "./_star_report";
import { useExports } from "./_shared";

const TABS = [
  ["overview", "Overview"], ["stars", "By star"], ["absences", "Absences"], ["locations", "Locations"], ["report", "Star report"],
] as const;
type Tab = (typeof TABS)[number][0];

function ReportsInner({ star, kind }: { star: string | null; kind: string | null }) {
  const [tab, setTab] = useState<Tab>(star || kind ? "report" : "overview");
  // Once opened, the star report stays on the page behind the other tabs: checking a date on Absences
  // used to wipe the reason for leaving someone had just typed. A new `n` starts it over.
  const [form, setForm] = useState<{ n: number; kind: ReportKind } | null>(
    star || kind ? { n: 0, kind: kind && kind in KIND_LABELS ? (kind as ReportKind) : "annual" } : null);
  const [starId, setStarId] = useState<string | null>(star);
  const [range, setRange] = useState(() => presetRange("this-year"));
  const [programId, setProgramId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [absenceNotes, setAbsenceNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportingRoster, setExportingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const exports = useExports();
  const reportTab = useRef<HTMLButtonElement>(null);

  const programs = usePrograms().data ?? [];
  const programName = programs.find((p) => p.id === programId)?.name ?? null;
  const reportQ = useReports(range.from, range.to);
  const report = reportQ.data ?? null;
  const stale = reportQ.isPlaceholderData;
  const filter = useMemo(
    () => ({ from: range.from, to: range.to, programId, programName, search }),
    [range.from, range.to, programId, programName, search]);

  // The CRM started in September 2026: without saying so, "this year" reads as a full year.
  const begins = report?.firstClassOn && (!report.from || report.firstClassOn > report.from) ? report.firstClassOn : null;

  /** From a button far down the By star list, so bring the top of the new tab, and the keyboard, along. */
  function makeReport(id: string) {
    if (id !== starId || !form) setForm({ n: (form?.n ?? 0) + 1, kind: "annual" });
    setStarId(id);
    setTab("report");
    reportTab.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function exportSummary() {
    if (!report || stale) return;
    const t = report.totals;
    const att = report.attendance;
    const period = rangeText(report.from, report.to);
    const today = fullDate(localDateKey());
    void exports.save(
      "reports-summary",
      [
        ["Dates covered", period],
        ...(begins ? [["First class on record", fullDate(begins)]] : []),
        [],
        ["Program", `Active today (${today}), main program`, "Stars attended", "Classes", "Present", "Absent", "Attendance rate %"],
        ...report.programs.map((p) => [p.name, p.enrolled, p.starsAttended, p.sessions, p.present, p.absent, p.present + p.absent ? p.attendancePct : null]),
        [],
        ["All programs", period],
        ["Attendance rate %", att.present + att.absent ? att.presentRatePct : null],
        ["Present", att.present],
        ["Absent", att.absent],
        ["Rescheduled (not counted)", att.rescheduled],
        ["Not scheduled (not counted)", att.notScheduled],
        ["Stars who attended", t.starsAttended],
        [],
        ["Today", today],
        ["Stars on file", t.totalParticipants],
        ["Active", t.activeParticipants],
        ["Needs attention", t.attention],
        ["Auth pending", t.authPending],
        ["Prospective", t.prospective],
        ["Inquiry", t.inquiry],
        ["Former", t.former],
        ["Not interested", t.notInterested],
        ["Open tasks", t.openTasks],
        ["Overdue tasks", t.overdueTasks],
      ],
      report.programs.length, `shining-stars-summary-${rangeSlug(report.from, report.to)}.csv`, `Program totals and org-wide counts, ${period}`);
  }

  async function exportRoster() {
    setExportingRoster(true);
    setRosterError(null);
    try {
      const stars = await participantsApi.getAll();
      await exports.save(
        "participant-roster",
        [
          ["Name", "Preferred name first", "Program", "Second program", "Status", "Start date"],
          ...stars.map((p) => [p.fullName, p.displayName, p.programName, p.secondaryProgramName, STAR_STATUS_LABELS[p.status], p.startDate]),
        ],
        stars.length, `participant-roster-${localDateKey()}.csv`, "Full roster, no filters applied");
    } catch (err) {
      setRosterError(describeApiError(err, "Couldn't load the roster. Try again."));
    } finally {
      setExportingRoster(false);
    }
  }

  return (
    <div className="adm-main">
      <div className="adm-topbar">
        <div className="titles">
          <h1>Reports</h1>
          <span className="date">{new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</span>
        </div>
        <div className="right">
          <button className="ss-btn" type="button" onClick={exportSummary} disabled={!report || stale}>
            <Download className="ss-btn-icon" />Summary CSV
          </button>
          <button className="ss-btn" type="button" onClick={exportRoster} disabled={exportingRoster}>
            <Download className="ss-btn-icon" />{exportingRoster ? "Exporting…" : "Roster CSV"}
          </button>
        </div>
      </div>

      <div className="adm-content">
        {exports.warning && (
          <div className="ss-alert is-warning" role="alert">
            <AlertTriangle />
            <span className="ss-alert-text"><strong>Export not recorded in the audit log.</strong> {exports.warning}</span>
            <button className="ss-alert-action rpt-dismiss" type="button" onClick={exports.dismiss}>Dismiss</button>
          </div>
        )}
        {rosterError && <div className="ss-alert is-danger" role="alert"><AlertTriangle /><span className="ss-alert-text">{rosterError}</span></div>}

        <div className="rpt-tabs" role="group" aria-label="Reports">
          {TABS.map(([key, label]) => (
            <button key={key} ref={key === "report" ? reportTab : undefined} type="button" aria-pressed={tab === key} disabled={busy && tab !== key}
              className={`ss-chip${tab === key ? " is-active" : ""}`} onClick={() => { setTab(key); if (key === "report" && !form) setForm({ n: 0, kind: "annual" }); }}>
              {label}
            </button>
          ))}
        </div>

        {form && (
          <div hidden={tab !== "report"}>
            <StarReportTab key={form.n} showing={tab === "report"} starId={starId} onStar={setStarId} initialKind={form.kind} onBusy={setBusy}
              onDownloaded={(fileName, scope) => void exports.record("star-report", 1, fileName, scope)} />
          </div>
        )}
        {tab !== "report" && (
          <>
            <div className="filter-bar rpt-pills">
              <DateRangePicker value={range} onChange={setRange} />
              {tab !== "overview" && (
                <>
                  <span className="sep" aria-hidden="true" />
                  <ProgramPills programs={programs} value={programId} onChange={setProgramId} allLabel="All programs" compact />
                </>
              )}
              {(tab === "stars" || tab === "absences") && (
                <label className="search">
                  <Search aria-hidden="true" />
                  <input type="search" placeholder="Search stars" aria-label="Search stars" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
              )}
            </div>

            {begins && !stale && <p className="rpt-hint">Attendance in the CRM begins {fullDate(begins)}. Earlier classes are not in these figures.</p>}

            {tab === "absences" ? (
              <AbsencesTable key={`${range.from}:${range.to}`} filter={filter} withNotes={absenceNotes} onWithNotes={setAbsenceNotes} onExport={exports.save} />
            ) : reportQ.isError ? (
              <LoadError title="Couldn't load reports" error={reportQ.error} onRetry={() => reportQ.refetch()} />
            ) : (
              <div className={`rpt-body${stale ? " rpt-stale" : ""}`} aria-busy={stale || reportQ.isPending}>
                {tab === "overview" && <Overview report={report} loading={reportQ.isPending} />}
                {tab === "stars" && <StarsTable report={report} loading={reportQ.isPending} stale={stale} filter={filter} onExport={exports.save} onMakeReport={makeReport} />}
                {tab === "locations" && <LocationsTable report={report} loading={reportQ.isPending} stale={stale} filter={filter} onExport={exports.save} />}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Links here can name a star and a kind: /reports?star=…&kind=exit. A new link starts the page over.
 * Once read, the address goes back to /reports: left there, a refresh reopened that star, and later
 * links to Reports were sent back to it (see tasks/page.tsx). The plain address changes nothing here.
 */
function ReportsWithParams() {
  const params = useSearchParams();
  const now = params.toString();
  const [link, setLink] = useState({ query: now, n: 0 });
  if (now && now !== link.query) setLink({ query: now, n: link.n + 1 });
  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => window.history.replaceState(null, "", "/reports"), 0);
    return () => clearTimeout(t);
  }, [now]);
  const read = new URLSearchParams(link.query);
  return <ReportsInner key={link.n} star={read.get("star")} kind={read.get("kind")} />;
}

// useSearchParams requires a Suspense boundary for static prerendering.
export default function ReportsPage() {
  return <Suspense fallback={null}><ReportsWithParams /></Suspense>;
}
