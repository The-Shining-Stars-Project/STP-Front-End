"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Info } from "lucide-react";
import { tasksApi } from "@/lib/api/tasks";
import { auditApi } from "@/lib/api/audit";
import { saveCsv } from "@/lib/csv";
import { presetRange, rangeSlug, rangeText, type DateRange } from "@/lib/dateRange";
import DateRangePicker from "../components/DateRangePicker";
import LoadError from "@/app/components/LoadError";
import type { TaskRole } from "@/lib/types/api";
import { TASK_ROLES, roleLabel } from "./_modal";

const COLUMNS: (TaskRole | "None")[] = [...TASK_ROLES.map((r) => r.value), "None"];
const columnLabel = (c: TaskRole | "None") => (c === "None" ? "No role" : TASK_ROLES.find((r) => r.value === c)!.short);

/**
 * Completed by (Rachel, Oct 2026): who finished which tasks between two dates, per job-title role,
 * for annual evaluations. Visible to all staff by client decision (Oct 27); the API audits every read.
 * Dates are org-local. Rows reconstructed from the audit log for tasks finished before
 * tracking began are marked "est." and counted separately so nobody mistakes them for exact.
 */
export default function CompletionsReport() {
  const [range, setRange] = useState(() => presetRange("this-month"));
  const [person, setPerson] = useState<string | null>(null);
  const [auditWarning, setAuditWarning] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["tasks", "completions", range.from, range.to],
    queryFn: () => tasksApi.getCompletions(range.from, range.to),
  });
  const report = q.data;
  const period = rangeText(range.from, range.to);

  function changeRange(next: DateRange) {
    setPerson(null);
    setRange(next);
  }

  const items = useMemo(
    () => (report?.items ?? []).filter((i) => person === null || i.userId === person),
    [report, person],
  );
  const anyEstimated = (report?.people ?? []).some((p) => p.estimated > 0);
  const oneYear = new Set((report?.items ?? []).map((i) => i.completedAt.slice(0, 4))).size <= 1;

  async function exportCsv() {
    if (!report) return;
    const fileName = `task-completions-${rangeSlug(range.from, range.to)}.csv`;
    const rows: (string | number)[][] = [
      ["Person", ...COLUMNS.map(columnLabel), "Total", "Estimated"],
      ...report.people.map((p) => [p.name, ...COLUMNS.map((c) => p.byRole[c] ?? 0), p.total, p.estimated]),
      [],
      ["Completed", "Person", "Role", "Task", "Project", "Estimated"],
      ...report.items.map((i) => [i.completedAt.replace("T", " "), i.name, roleLabel(i.role) ?? "No role", i.taskName, i.projectTitle, i.estimated ? "yes" : ""]),
    ];
    saveCsv(rows, fileName);
    // Same rule as the Reports page: the file is saved first, then the export is recorded;
    // a failed record surfaces instead of vanishing.
    try {
      await auditApi.recordExport({ exportKind: "task-completions", rowCount: report.items.length, fileName, scope: period });
      setAuditWarning(null);
    } catch {
      setAuditWarning(`“${fileName}” downloaded, but it could not be recorded in the audit log. The report itself was logged when it loaded.`);
    }
  }

  const cell: React.CSSProperties = { padding: "8px 10px", textAlign: "right", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <DateRangePicker value={range} onChange={changeRange} />
        <button type="button" className="ss-btn" style={{ marginLeft: "auto" }} disabled={!report || report.items.length === 0} onClick={exportCsv}>
          <Download className="ss-btn-icon" />Export CSV
        </button>
      </div>

      <div className="info-note">
        <Info />
        <span>
          Counts the tasks each person marked Done in these dates, by the task&apos;s role. It credits whoever was signed in, so it&apos;s only accurate when everyone uses their own login.
          {anyEstimated && " Rows marked est. were finished before tracking started and are estimated from the activity log."}
        </span>
      </div>

      {auditWarning && <div role="alert" className="ss-alert is-warning" style={{ margin: 0 }}><span className="ss-alert-text">{auditWarning}</span></div>}

      {q.isPending ? (
        <div style={{ padding: "40px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>Loading…</div>
      ) : q.isError ? (
        <LoadError title="Couldn't load the report" error={q.error} onRetry={() => q.refetch()} />
      ) : !report || report.people.length === 0 ? (
        <div style={{ padding: "40px 0", textAlign: "center", color: "var(--fg-tertiary)", fontSize: 13 }}>No tasks were completed {range.preset === "all" ? "yet" : `in these dates (${period})`}.</div>
      ) : (
        <>
          <div className="proj" style={{ overflowX: "auto" }}>
            <table className="tbl" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: "8px 10px" }}>Person</th>
                  {COLUMNS.map((c) => <th key={c} style={cell}>{columnLabel(c)}</th>)}
                  <th style={cell}>Total</th>
                </tr>
              </thead>
              <tbody>
                {report.people.map((p) => (
                  <tr key={p.userId} className="task-row-editable" tabIndex={0} aria-pressed={person === p.userId}
                    onClick={() => setPerson(person === p.userId ? null : p.userId)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPerson(person === p.userId ? null : p.userId); } }}
                    style={person === p.userId ? { outline: "2px solid var(--primary)", outlineOffset: -2 } : undefined}
                    title="Show this person's tasks below">
                    <td style={{ padding: "8px 10px" }}>
                      {p.name}
                      {p.estimated > 0 && <span style={{ fontSize: 11, color: "var(--fg-tertiary)" }}> · {p.estimated} est.</span>}
                    </td>
                    {COLUMNS.map((c) => <td key={c} style={{ ...cell, color: p.byRole[c] ? "var(--fg)" : "var(--fg-tertiary)" }}>{p.byRole[c] ?? 0}</td>)}
                    <td style={{ ...cell, fontWeight: "var(--w-medium)" }}>{p.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ss-label" style={{ color: "var(--fg-tertiary)" }}>
            {person ? `Tasks completed by ${report.people.find((p) => p.userId === person)?.name}` : "All completed tasks"} ({items.length})
          </div>
          <div className="proj">
            <table className="tbl">
              <tbody>
                {items.map((i) => (
                  <tr key={i.taskId}>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap", color: "var(--fg-secondary)", fontVariantNumeric: "tabular-nums" }}>
                      {new Date(i.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(oneYear ? {} : { year: "numeric" }) })}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <div className="task-name"><span className="tn">{i.taskName}</span><span className="tc">{i.projectTitle}</span></div>
                    </td>
                    <td style={{ padding: "8px 10px" }}>{roleLabel(i.role) ? <span className="ss-chip" style={{ fontSize: 11 }}>{roleLabel(i.role)}</span> : <span style={{ color: "var(--fg-tertiary)", fontSize: 12 }}>No role</span>}</td>
                    <td style={{ padding: "8px 10px" }}>{i.name}{i.estimated && <span style={{ fontSize: 11, color: "var(--fg-tertiary)" }}> (est.)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
