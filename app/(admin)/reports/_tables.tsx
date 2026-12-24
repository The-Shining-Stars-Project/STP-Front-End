"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarX, ChevronDown, ChevronUp, Download, FileText, MapPin, Users } from "lucide-react";
import Widget from "../components/Widget";
import { SkeletonList } from "../components/Skeleton";
import LoadError from "@/app/components/LoadError";
import { useAbsences } from "@/lib/api/hooks";
import { fullDate, rangeSlug, rangeText } from "@/lib/dateRange";
import { STAR_STATUS_LABELS } from "@/lib/starStatus";
import type { ReportsDto, StarAttendanceReportDto } from "@/lib/types/api";
import { EmptyRow, ProgramName, RateBar, type SaveExport } from "./_shared";

type Filter = { from: string | null; to: string | null; programId: string | null; programName: string | null; search: string };

const PAGE = 100;

const matches = (f: Filter, r: { programId: string; name: string; displayName: string }) =>
  (f.programId === null || r.programId === f.programId)
  && (f.search.trim() === "" || `${r.name} ${r.displayName}`.toLowerCase().includes(f.search.trim().toLowerCase()));

/** What was in the file, for the audit log. Says that a search was on, never what was typed. */
const scopeOf = (f: Filter) =>
  `${f.programName ?? "All programs"}, ${rangeText(f.from, f.to)}${f.search.trim() ? ", narrowed by a name search" : ""}`;

function CsvButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button className="ss-btn" type="button" onClick={onClick} disabled={disabled}>
      <Download className="ss-btn-icon" />Download CSV
    </button>
  );
}

// ── By star ───────────────────────────────────────────────────────────────────

type SortKey = "name" | "present" | "absent" | "unmarked" | "rate";
const counted = (s: StarAttendanceReportDto) => s.present + s.absent;

/** `stale`: the figures are still the last dates' while new ones load, so a CSV would carry the wrong dates. */
export function StarsTable({ report, loading, stale, filter, onExport, onMakeReport }: {
  report: ReportsDto | null; loading: boolean; stale: boolean; filter: Filter; onExport: SaveExport; onMakeReport: (participantId: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "name", desc: false });

  const rows = useMemo(() => {
    // By name first, so stars with the same number in another column stay in name order.
    const list = (report?.starAttendance ?? []).filter((r) => matches(filter, r))
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.programName.localeCompare(b.programName));
    if (sort.key === "name") return sort.desc ? list.reverse() : list;
    // Someone with nothing marked has no rate, so they go last whichever way it is sorted.
    const value = (s: StarAttendanceReportDto) => (sort.key === "rate" ? s.presentRatePct : s[sort.key as "present"]);
    return list.sort((a, b) =>
      (sort.key === "rate" ? Number(counted(b) > 0) - Number(counted(a) > 0) : 0)
      || (sort.desc ? value(b) - value(a) : value(a) - value(b)));
  }, [report, filter, sort]);

  const header = (key: SortKey, label: string) => (
    <th scope="col" className={`sortable${key === "name" || key === "rate" ? "" : " num"}`}
      aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button type="button" className="th-sort"
        onClick={() => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "name" && key !== "rate" }))}>
        {label}
        {sort.key === key && <span className="caret">{sort.desc ? <ChevronDown /> : <ChevronUp />}</span>}
      </button>
    </th>
  );

  function download() {
    void onExport(
      "star-attendance",
      [
        ["Name", "Preferred name first", "Program", "Location", "Status today", "Present", "Absent", "Not marked", "Rescheduled", "Not scheduled", "Attendance rate %"],
        ...rows.map((s) => [s.name, s.displayName, s.programName, s.locations.join("; "), STAR_STATUS_LABELS[s.status], s.present, s.absent, s.unmarked, s.rescheduled, s.notScheduled, counted(s) ? s.presentRatePct : null]),
      ],
      rows.length, `star-attendance-${rangeSlug(filter.from, filter.to)}.csv`, scopeOf(filter));
  }

  return (
    <Widget id="stars-heading" title={`Attendance by star${report ? ` (${rows.length})` : ""}`} icon={<Users className="ico ico--primary" />} bodyClass="flush"
      action={<CsvButton onClick={download} disabled={!report || stale || rows.length === 0} />}>
      {loading ? <SkeletonList rows={6} /> : rows.length === 0 ? (
        <EmptyRow>No stars match. Try other dates or another program.</EmptyRow>
      ) : (
        <>
          <p className="rpt-note">A star in two programs has a line for each. Not marked means others in the class were marked and this star wasn&apos;t. Rescheduled and Not scheduled are left out of the rate. Not scheduled includes class days that aren&apos;t the star&apos;s days.</p>
          <div className="tbl-scroll">
            <table className="tbl rpt-tbl" style={{ minWidth: 1000 }}>
              <thead>
                <tr>
                  {header("name", "Star")}
                  <th scope="col">Program</th>
                  <th scope="col">Location</th>
                  {header("present", "Present")}
                  {header("absent", "Absent")}
                  {header("unmarked", "Not marked")}
                  <th scope="col" className="num">Rescheduled</th>
                  <th scope="col" className="num">Not scheduled</th>
                  {header("rate", "Attendance rate")}
                  <th scope="col"><span className="sr-only">Report</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={`${s.participantId}:${s.programId}`}>
                    <th scope="row">
                      <Link href={`/students/${s.participantId}`}>{s.displayName}</Link>
                      {s.status !== "Active" && <span className="ss-meta"> ({STAR_STATUS_LABELS[s.status]})</span>}
                    </th>
                    <td><ProgramName name={s.programName} colorHex={s.programColorHex} /></td>
                    <td className="place">{s.locations.join(", ") || "—"}</td>
                    <td className="num">{s.present}</td>
                    <td className="num">{s.absent}</td>
                    <td className="num">{s.unmarked}</td>
                    <td className="num">{s.rescheduled}</td>
                    <td className="num">{s.notScheduled}</td>
                    <td><RateBar present={s.present} absent={s.absent} pct={s.presentRatePct} colorHex={s.programColorHex} /></td>
                    <td>
                      <button type="button" className="ss-btn" onClick={() => onMakeReport(s.participantId)} aria-label={`Make a report for ${s.displayName}`}>
                        <FileText className="ss-btn-icon" />Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Widget>
  );
}

// ── Absences ──────────────────────────────────────────────────────────────────

export function AbsencesTable({ filter, withNotes, onWithNotes, onExport }: {
  filter: Filter; withNotes: boolean; onWithNotes: (on: boolean) => void; onExport: SaveExport;
}) {
  const q = useAbsences(filter.from, filter.to);
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => (q.data ?? []).filter((r) => matches(filter, r)), [q.data, filter]);

  if (q.isError) return <LoadError title="Couldn't load absences" error={q.error} onRetry={() => q.refetch()} />;

  function download() {
    void onExport(
      "absences",
      [
        ["Date", "Name", "Preferred name first", "Program", "Location", ...(withNotes ? ["Notes"] : [])],
        ...rows.map((r) => [r.date, r.name, r.displayName, r.programName, r.location, ...(withNotes ? [r.notes.join("\n")] : [])]),
      ],
      rows.length, `absences-${rangeSlug(filter.from, filter.to)}.csv`, `${scopeOf(filter)}${withNotes ? ", with notes" : ""}`);
  }

  return (
    <div className={q.isPlaceholderData ? "rpt-stale" : undefined}>
      <Widget id="absences-heading" title={`Absences${q.data ? ` (${rows.length})` : ""}`} icon={<CalendarX className="ico ico--primary" />} bodyClass="flush"
        action={
          <div className="rpt-actions">
            <label className="rpt-check"><input type="checkbox" checked={withNotes} onChange={(e) => onWithNotes(e.target.checked)} />Notes in the CSV</label>
            <CsvButton onClick={download} disabled={!q.data || q.isPlaceholderData || rows.length === 0} />
          </div>
        }>
        {q.isPending ? <SkeletonList rows={6} /> : rows.length === 0 ? (
          <EmptyRow>No absences match. Try other dates or another program.</EmptyRow>
        ) : (
          <>
            <div className="tbl-scroll">
              <table className="tbl rpt-tbl" style={{ minWidth: 760 }}>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Star</th>
                    <th scope="col">Program</th>
                    <th scope="col">Location</th>
                    <th scope="col" style={{ width: "36%" }}>Class notes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map((r) => (
                    <tr key={`${r.participantId}:${r.programId}:${r.date}`}>
                      <td className="nowrap">{fullDate(r.date)}</td>
                      <th scope="row">
                        <Link href={`/students/${r.participantId}`}>{r.displayName}</Link>
                        {r.status !== "Active" && <span className="ss-meta"> ({STAR_STATUS_LABELS[r.status]})</span>}
                      </th>
                      <td><ProgramName name={r.programName} colorHex={r.programColorHex} /></td>
                      <td className="place">{r.location}</td>
                      <td className="notes">{r.notes.join("\n") || <span className="ss-meta">No note</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > shown && (
              <div className="rpt-more">
                <button type="button" className="ss-btn" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button>
                <span className="ss-meta">Showing {shown} of {rows.length}. The CSV has them all.</span>
              </div>
            )}
          </>
        )}
      </Widget>
    </div>
  );
}

// ── Locations ─────────────────────────────────────────────────────────────────

export function LocationsTable({ report, loading, stale, filter, onExport }: {
  report: ReportsDto | null; loading: boolean; stale: boolean; filter: Filter; onExport: SaveExport;
}) {
  const rows = (report?.locations ?? []).filter((r) => filter.programId === null || r.programId === filter.programId);

  function download() {
    void onExport(
      "locations",
      [
        ["Program", "Location", "Stars", "Present", "Absent", "Attendance rate %"],
        ...rows.map((r) => [r.programName, r.location, r.stars, r.present, r.absent, r.present + r.absent ? r.presentRatePct : null]),
      ],
      rows.length, `attendance-by-location-${rangeSlug(filter.from, filter.to)}.csv`, scopeOf({ ...filter, search: "" }));
  }

  return (
    <Widget id="locations-heading" title="Attendance by location" icon={<MapPin className="ico ico--primary" />} bodyClass="flush"
      action={<CsvButton onClick={download} disabled={!report || stale || rows.length === 0} />}>
      {loading ? <SkeletonList rows={4} /> : rows.length === 0 ? (
        <EmptyRow>No attendance in these dates.</EmptyRow>
      ) : (
        <>
          <p className="rpt-note">Locations come from the Roster: the one set for that quarter, or the last one set before it. To fix a line that says no location, set it on the <Link href="/roster">Roster</Link>.</p>
          <div className="tbl-scroll">
            <table className="tbl rpt-tbl" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  <th scope="col">Location</th>
                  <th scope="col">Program</th>
                  <th scope="col" className="num">Stars</th>
                  <th scope="col" className="num">Present</th>
                  <th scope="col" className="num">Absent</th>
                  <th scope="col" style={{ width: "28%" }}>Attendance rate</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.programId}:${r.location}`}>
                    <th scope="row" style={r.hasLocation ? undefined : { color: "var(--fg-secondary)", fontWeight: 400 }}>{r.location}</th>
                    <td><ProgramName name={r.programName} colorHex={r.programColorHex} /></td>
                    <td className="num">{r.stars}</td>
                    <td className="num">{r.present}</td>
                    <td className="num">{r.absent}</td>
                    <td><RateBar present={r.present} absent={r.absent} pct={r.presentRatePct} colorHex={r.programColorHex} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Widget>
  );
}
