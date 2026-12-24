"use client";

import Link from "next/link";
import { AlertTriangle, Check, CalendarCheck, ClipboardList, Drama, GitBranch, GraduationCap, Users } from "lucide-react";
import Widget from "../components/Widget";
import StatCard from "../components/StatCard";
import StaffList from "../components/StaffList";
import { Skeleton, SkeletonList } from "../components/Skeleton";
import { fullDate, rangeText } from "@/lib/dateRange";
import type { ReportTotalsDto, ReportsDto } from "@/lib/types/api";
import { EmptyRow, ProgramName, RateBar } from "./_shared";

const STATUS_ROWS: { key: keyof ReportTotalsDto; label: string; cls: string }[] = [
  { key: "activeParticipants", label: "Active", cls: "success" },
  { key: "attention", label: "Needs attention", cls: "danger" },
  { key: "authPending", label: "Auth pending", cls: "warning" },
  { key: "prospective", label: "Prospective", cls: "info" },
  { key: "inquiry", label: "Inquiry", cls: "info" },
  { key: "former", label: "Former", cls: "neutral" },
  { key: "notInterested", label: "Not interested", cls: "neutral" },
];

/** Dates of the registers nobody marked, grouped by program so six dates take one line. */
function groupByProgram(rows: ReportsDto["blankRegisters"]) {
  const groups = new Map<string, { name: string; dates: string[] }>();
  for (const r of rows) {
    const g = groups.get(r.programId) ?? { name: r.programName, dates: [] };
    g.dates.push(r.date);
    groups.set(r.programId, g);
  }
  return [...groups.entries()];
}

export default function Overview({ report, loading }: { report: ReportsDto | null; loading: boolean }) {
  const t = report?.totals;
  const att = report?.attendance;
  const period = report ? rangeText(report.from, report.to) : "";
  const num = (v: React.ReactNode) => (loading ? <Skeleton w={48} h={22} style={{ marginTop: 2 }} /> : v);
  // Not scheduled is mostly class days that aren't the star's days, so it would swamp this line.
  const rescheduled = att?.rescheduled ?? 0;
  const maxStatus = t ? Math.max(1, ...STATUS_ROWS.map((r) => t[r.key])) : 1;
  const blank = report ? groupByProgram(report.blankRegisters) : [];

  return (
    <>
      <div className="adm-statgrid">
        <StatCard
          label="Attendance rate"
          num={num(att && att.present + att.absent > 0 ? `${att.presentRatePct}%` : "—")}
          delta={<><CalendarCheck aria-hidden />{(att?.present ?? 0).toLocaleString("en-US")} present · {(att?.absent ?? 0).toLocaleString("en-US")} absent{rescheduled > 0 ? ` · ${rescheduled.toLocaleString("en-US")} rescheduled` : ""}</>}
          deltaClass="muted"
        />
        <StatCard
          label="Stars who attended"
          num={num(t?.starsAttended ?? 0)}
          delta={<><Users aria-hidden />present at least once</>}
          deltaClass="muted"
        />
        <StatCard
          label="Active stars today"
          num={num(t?.activeParticipants ?? 0)}
          delta={<><Users aria-hidden />{t?.totalParticipants ?? 0} on file, any status</>}
          deltaClass="muted"
        />
        <StatCard
          label="Open tasks today"
          num={num(t?.openTasks ?? 0)}
          delta={(t?.overdueTasks ?? 0) > 0 ? <><AlertTriangle aria-hidden />{t?.overdueTasks} overdue</> : <><Check aria-hidden />none overdue</>}
          deltaClass={(t?.overdueTasks ?? 0) > 0 ? "warn" : "muted"}
          className={(t?.overdueTasks ?? 0) > 0 ? "is-warn" : undefined}
        />
      </div>

      <Widget id="programs-heading" title="Attendance by program" icon={<CalendarCheck className="ico ico--primary" />} bodyClass="flush">
        {loading ? (
          <SkeletonList rows={3} />
        ) : report && report.programs.length ? (
          <div className="tbl-scroll">
            <table className="tbl rpt-tbl" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th scope="col">Program</th>
                  <th scope="col" className="num" title="Active stars by main program, as of today">Active today</th>
                  <th scope="col" className="num">Stars attended</th>
                  <th scope="col" className="num">Classes</th>
                  <th scope="col" className="num">Present</th>
                  <th scope="col" className="num">Absent</th>
                  <th scope="col" style={{ width: "28%" }}>Attendance rate</th>
                </tr>
              </thead>
              <tbody>
                {report.programs.map((p) => (
                  <tr key={p.id}>
                    <th scope="row"><ProgramName name={p.name} colorHex={p.colorHex} /></th>
                    <td className="num">{p.enrolled}</td>
                    <td className="num">{p.starsAttended}</td>
                    <td className="num">{p.sessions}</td>
                    <td className="num">{p.present}</td>
                    <td className="num">{p.absent}</td>
                    <td><RateBar present={p.present} absent={p.absent} pct={p.attendancePct} colorHex={p.colorHex} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow>No programs yet.</EmptyRow>
        )}
      </Widget>

      {blank.length > 0 && (
        <Widget id="blank-heading" title="Classes opened but never marked" icon={<ClipboardList className="ico ico--primary" />} linkText="Open Attendance" linkHref="/attendance" bodyClass="widget-body--padded">
          <p className="rpt-note">Nobody was marked present or absent on these dates. If the class happened, mark it in Attendance. If it didn&apos;t, add that date as a closed day on the Calendar.</p>
          <dl className="rpt-facts">
            {blank.map(([id, g]) => (
              <div key={id}>
                <dt>{g.name} ({g.dates.length})</dt>
                <dd>{g.dates.map(fullDate).join("; ")}</dd>
              </div>
            ))}
          </dl>
        </Widget>
      )}

      <Widget id="events-heading" title="Productions and events" icon={<Drama className="ico ico--primary" />} bodyClass="flush">
        {loading ? (
          <SkeletonList rows={2} />
        ) : report && report.events.length ? (
          <div className="tbl-scroll">
            <table className="tbl rpt-tbl" style={{ minWidth: 620 }}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Event</th>
                  <th scope="col">Location</th>
                  <th scope="col" className="num">Present</th>
                  <th scope="col" className="num">Absent</th>
                </tr>
              </thead>
              <tbody>
                {report.events.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{fullDate(e.date)}</td>
                    <th scope="row">{e.title} <span className="ss-meta">({e.category})</span></th>
                    <td>{[...e.locations, e.venue].filter(Boolean).join(", ") || "—"}</td>
                    <td className="num">{e.present}</td>
                    <td className="num">{e.absent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow>No productions or events {period === "since the beginning" ? "yet" : `for ${period}`}.</EmptyRow>
        )}
      </Widget>

      <div className="adm-row2">
        <Widget id="status-heading" title="Stars by status today" icon={<GitBranch className="ico ico--primary" />} bodyClass="widget-body--padded">
          {loading || !t ? (
            <SkeletonList rows={3} />
          ) : (
            <div className="rpt-status">
              {STATUS_ROWS.map((row) => (
                <div key={row.key}>
                  <div className="top"><span>{row.label}</span><span className="count">{t[row.key]}</span></div>
                  <div className="ss-progress" aria-hidden="true">
                    <div className={`ss-progress-fill ${row.cls}`} style={{ width: `${Math.round((t[row.key] / maxStatus) * 100)}%`, background: `var(--${row.cls})` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Widget>

        <Widget id="onboard-heading" title="Staff onboarding today" icon={<GraduationCap className="ico ico--primary" />}>
          {loading ? (
            <SkeletonList rows={3} />
          ) : report?.staffOnboarding.length ? (
            <>
              {/* The API counts current staff only; former staff (with an end date) are left out. */}
              <p className="rpt-note">{report.totals.fullyOnboardedStaff} of {report.totals.staff} current staff fully onboarded</p>
              <StaffList items={report.staffOnboarding.map((s) => ({ id: s.id, nm: s.name, pct: s.pct, fill: s.pct === 100 ? "success" : s.pct >= 50 ? "warning" : "danger" }))} />
            </>
          ) : (
            <EmptyRow>No staff yet. <Link href="/staff">Add staff</Link></EmptyRow>
          )}
        </Widget>
      </div>
    </>
  );
}
