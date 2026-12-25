"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { parseLocalDate, localDateKey } from "@/lib/format";
import { programTint } from "@/lib/programColor";
import {
  Plus,
  TrendingUp,
  Users,
  AlertTriangle,
  AlertCircle,
  Calendar,
  GitBranch,
  CheckSquare,
  UserCheck,
  BarChart3,
  Check,
} from "lucide-react";
import { buildAlerts } from "./_alerts";
import AlertList from "../components/AlertList";
import PipelineList from "../components/PipelineList";
import TasksList from "../components/TasksList";
import StaffList from "../components/StaffList";
import Widget from "../components/Widget";
import StatCard from "../components/StatCard";
import { Skeleton, SkeletonList } from "../components/Skeleton";
import BarChart from "../components/BarChart";
import AddParticipantModal from "../components/AddParticipantModal";
import { useDashboard, useOpenBugReportCount, queryKeys } from "@/lib/api/hooks";
import { useAuth } from "@/lib/auth/AuthProvider";
import { alertsApi } from "@/lib/api/alerts";
import { tasksApi } from "@/lib/api/tasks";
import { describeApiError } from "@/lib/api/client";
import LoadError from "@/app/components/LoadError";
import type {
  DashboardDto,
  ParticipantSummaryDto,
  AttendanceRosterEntryDto,
  ProjectDto,
  StaffSummaryDto,
  ProgramSummaryDto,
  CalendarEventDto,
  ParticipantStatus,
} from "@/lib/types/api";

// ── Helpers ───────────────────────────────────────────────────────────────────

const parseDate = parseLocalDate;
const shortDate = (s: string) => parseDate(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const STATUS_BADGE: Record<ParticipantStatus, { type: string; text: string }> = {
  Active:      { type: "active",      text: "Active" },
  Prospective: { type: "prospective", text: "Prospective" },
  Attention:   { type: "attention",   text: "Needs attention" },
  Former:      { type: "info",        text: "Former" },
  AuthPending: { type: "prospective", text: "Auth pending" },
  Inquiry:     { type: "prospective", text: "Inquiry" },
  NotInterested: { type: "info",      text: "Not interested" },
};
const STATUS_ORDER: Record<ParticipantStatus, number> = { Attention: 0, AuthPending: 1, Prospective: 2, Inquiry: 3, Active: 4, Former: 5, NotInterested: 6 };

/** Rows each box shows before "Show all" / "View all". */
const ALERT_ROWS = 6;
const TASK_ROWS = 5;

function EmptyRow({ text }: { text: string }) {
  return <div style={{ padding: "18px 0", textAlign: "center", fontSize: 13, color: "var(--fg-tertiary)" }}>{text}</div>;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  // Cached + deduplicated via React Query (#34); errors surface instead of
  // rendering as fake empty stats (#35).
  const dashboard = useDashboard();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user, isAdmin, canManage } = useAuth();
  const bugReportCount = useOpenBugReportCount(isAdmin);
  // A switched-off query still hands back what it has cached, so check the role here too.
  const openBugReports = isAdmin ? bugReportCount.data?.open ?? 0 : 0;
  const loading = dashboard.isPending;
  const [addOpen, setAddOpen] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [everyonesTasks, setEveryonesTasks] = useState(false);
  const [allAlerts, setAllAlerts] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  /** Read out after a dismissal, since the row just disappears. */
  const [alertSaid, setAlertSaid] = useState("");
  const alertsBox = useRef<HTMLDivElement>(null);
  /** When the list last moved up a row, so a tap already on its way doesn't hit the next alert. */
  const alertMovedAt = useRef(-Infinity);
  const participants: ParticipantSummaryDto[] = dashboard.data?.participants ?? [];
  // Rescheduled and Not scheduled are left out of every rate, so they are left out here too.
  const roster: AttendanceRosterEntryDto[] = useMemo(
    () => (dashboard.data?.todayRoster ?? []).filter((r) => r.status !== "Rescheduled" && r.status !== "NotScheduled"),
    [dashboard.data?.todayRoster]
  );
  const projects: ProjectDto[] = dashboard.data?.projects ?? [];
  const staff: StaffSummaryDto[] = dashboard.data?.staff ?? [];
  const programs: ProgramSummaryDto[] = dashboard.data?.programs ?? [];
  const events: CalendarEventDto[] = dashboard.data?.events ?? [];

  // Event dots are coloured from colorHex: slug CSS skips slugs like "pathways:-manteca".
  const progColorById = useMemo(
    () => Object.fromEntries(programs.map((p) => [p.id, p.colorHex])),
    [programs]
  );

  // ── Stats ────────────────────────────────────────────────────────────────────
  const activeCount = participants.filter((p) => p.status === "Active").length;
  const newThisMonth = useMemo(() => {
    const now = new Date();
    return participants.filter((p) => {
      const d = parseDate(p.startDate);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
  }, [participants]);

  const presentToday = roster.filter((r) => r.status === "Present").length;
  const rosterTotal = roster.length;
  const attPct = rosterTotal ? Math.round((presentToday / rosterTotal) * 100) : 0;

  const allTasks = useMemo(
    () => projects.flatMap((p) => p.tasks.map((t) => ({ t, project: p.title }))),
    [projects]
  );
  const openTasks = allTasks.filter((x) => x.t.taskStatus !== "Done");
  const overdueCount = allTasks.filter((x) => x.t.isOverdue || x.t.taskStatus === "Overdue").length;

  const docAlertParticipants = participants.filter((p) => p.hasDocAlerts);

  // ── Alerts ────────────────────────────────────────────────────────────────────
  const { alerts, dismissed } = useMemo(
    () => buildAlerts({
      participants: dashboard.data?.participants ?? [],
      staff: dashboard.data?.staff ?? [],
      hidden: dashboard.data?.hiddenAlerts ?? [],
      openBugReports,
    }),
    [dashboard.data, openBugReports]
  );
  // The bug report row is extra: it must not push the sixth alert out of sight.
  const alertRows = ALERT_ROWS + (openBugReports > 0 ? 1 : 0);

  // ── Upcoming events ────────────────────────────────────────────────────────────
  const upcoming = useMemo(() => {
    // The viewer's LOCAL day: the UTC day (toISOString) flipped to tomorrow after ~5 pm
    // Pacific and hid the rest of today's events.
    const todayStr = localDateKey();
    return events
      .filter((e) => e.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5)
      .map((e) => {
        const d = parseDate(e.date);
        const colorHex = e.programId ? progColorById[e.programId] : undefined;
        return {
          // A repeating event is in here once per day it falls on, all with the same id.
          key: `${e.id}:${e.date}`,
          d: String(d.getDate()).padStart(2, "0"),
          month: d.toLocaleDateString("en-US", { month: "short" }),
          title: e.title,
          dotColor: colorHex ? programTint(colorHex).accent : undefined,
          meta: [e.programName, e.timeRange, e.location].filter(Boolean).join(" · "),
        };
      });
  }, [events, progColorById]);

  // ── Pipeline ──────────────────────────────────────────────────────────────────
  const pipeline = useMemo(
    () =>
      participants
        .slice()
        .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9))
        .slice(0, 5)
        .map((p) => ({
          initials: p.initials,
          name: p.displayName,
          sub: p.programName,
          badge: STATUS_BADGE[p.status],
        })),
    [participants]
  );

  // ── Tasks list ──────────────────────────────────────────────────────────────────
  // Same rule as the Tasks page: the staff member linked to this login, else a name match.
  const myStaffId = user?.staffMemberId ?? staff.find((s) => !s.isFormer && s.fullName === user?.fullName)?.id ?? null;
  const myTasks = openTasks.filter((x) => myStaffId !== null && x.t.assignedToId === myStaffId);
  // Yours first (client, Dec 2026: people come here to review their own tasks). A login with no
  // staff record has no tasks of its own, so it gets everyone's and no switch.
  const showMine = myStaffId !== null && !everyonesTasks;
  const listedTasks = showMine ? myTasks : openTasks;
  const taskItems = useMemo(
    () =>
      listedTasks
        .slice()
        // Soonest due first, so overdue ones lead; no date goes last.
        .sort((a, b) => (a.t.dueDate ?? "9999").localeCompare(b.t.dueDate ?? "9999"))
        .slice(0, TASK_ROWS)
        .map((x) => ({
          id: x.t.id,
          href: `/tasks?edit=${x.t.id}`,
          nm: x.t.name,
          sub: x.project,
          due: x.t.isOverdue
            ? "Overdue"
            : x.t.dueDate
              ? `Due ${shortDate(x.t.dueDate)}`
              : x.t.taskStatus,
          overdue: x.t.isOverdue || x.t.taskStatus === "Overdue",
        })),
    [listedTasks]
  );

  async function completeTask(taskId: string) {
    setCompletingId(taskId);
    setTaskError(null);
    try {
      await tasksApi.updateTask(taskId, { taskStatus: "Done" });
      // Task lists live in both caches — refetch them (#34).
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    } catch (e) {
      setTaskError(describeApiError(e, "Couldn't mark the task done — try again."));
    } finally {
      setCompletingId(null);
    }
  }

  /** Dismisses an alert for this person, or brings it back. The rest of the dashboard is untouched. */
  async function setAlertHidden({ key, txt }: { key: string; txt: string }, hide: boolean) {
    if (performance.now() - alertMovedAt.current < 250) return;
    setAlertBusy(true);
    setAlertError(null);
    try {
      const saved = hide ? await alertsApi.hide(key) : await alertsApi.show(key);
      // A refetch already on its way would bring back the list from before this click. Stop it, and
      // ask again below: something else (a finished task, coming back to the tab) wanted that data.
      const reloading = queryClient.isFetching({ queryKey: queryKeys.dashboard }) > 0;
      await queryClient.cancelQueries({ queryKey: queryKeys.dashboard });
      queryClient.setQueryData<DashboardDto>(queryKeys.dashboard, (d) => d && {
        ...d,
        hiddenAlerts: [...(d.hiddenAlerts ?? []).filter((h) => h.alertKey !== key), ...(saved ? [saved] : [])],
      });
      if (reloading) void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      alertMovedAt.current = performance.now();
      setAlertSaid(saved ? `Dismissed until ${shortDate(saved.hiddenUntil)}: ${txt}` : `Back in the list: ${txt}`);
      // The button that was pressed is gone; keep keyboard and screen reader users in the box.
      alertsBox.current?.focus({ preventScroll: true });
    } catch (e) {
      setAlertError(describeApiError(e, hide ? "Couldn't dismiss that alert. Try again." : "Couldn't bring that alert back. Try again."));
    } finally {
      setAlertBusy(false);
    }
  }

  // ── Staff onboarding ─────────────────────────────────────────────────────────────
  // Current staff only: former staff no longer onboard (client ask, Oct 2026).
  const staffItems = useMemo(
    () =>
      staff
        .filter((s) => !s.isFormer)
        .sort((a, b) => a.onboardingProgressPct - b.onboardingProgressPct)
        .slice(0, 5)
        .map((s) => ({
          // Keyed by record id: two current staff can share a name (the duplicate Scott Davis).
          id: s.id,
          nm: s.fullName,
          pct: s.onboardingProgressPct,
          fill: s.onboardingProgressPct === 100 ? "success" : s.onboardingProgressPct >= 50 ? "warning" : "danger",
        })),
    [staff]
  );

  // ── Attendance today by program (real data; replaces the mock weekly chart) ──────
  const chartColumns = useMemo(() => {
    const by = new Map<string, { name: string; present: number; total: number }>(); // by program id
    roster.forEach((r) => {
      const cur = by.get(r.programId) ?? { name: r.programName, present: 0, total: 0 };
      cur.total += 1;
      if (r.status === "Present") cur.present += 1;
      by.set(r.programId, cur);
    });
    return Array.from(by.entries()).map(([programId, v]) => ({
      color: programTint(progColorById[programId]).accent,
      label: v.name,
      bars: [{ pct: v.total ? Math.round((v.present / v.total) * 100) : 0, day: "Today" }],
    }));
  }, [roster, progColorById]);

  const dash = (v: React.ReactNode) => (loading ? <Skeleton w={48} h={22} style={{ marginTop: 2 }} /> : v);

  return (
    <div className="adm-main">
      <div className="adm-topbar">
        <div className="titles">
          <h1>Dashboard</h1>
          <span className="date">{new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</span>
        </div>
        <div className="right">
          <div className="row tight flex items-center gap-1.5">
            {programs.map((p) => (
              <span className="ss-chip ss-chip--static" key={p.id}>
                <span className="ss-dot" style={{ background: programTint(p.colorHex).accent }} />
                {p.name}
              </span>
            ))}
          </div>
          {/* Adding a star is management work (the API's ManagementWrite policy) — teachers
              don't get the button. After saving, open the new star so it can't look lost. */}
          {canManage && (
            <button className="ss-btn ss-btn-primary" type="button" onClick={() => setAddOpen(true)}>
              <Plus className="ss-btn-icon" />
              Add star
            </button>
          )}
        </div>
      </div>

      <div className="adm-content">
        {dashboard.isError && (
          <LoadError
            title="Couldn't load the dashboard"
            error={dashboard.error}
            onRetry={() => dashboard.refetch()}
          />
        )}
        {/* stat grid */}
        <div className="adm-statgrid">
          <StatCard
            label="Active Stars"
            num={dash(activeCount)}
            delta={newThisMonth > 0 ? <><TrendingUp /> +{newThisMonth} this month</> : <><Users /> {participants.length} total</>}
            deltaClass={newThisMonth > 0 ? "up" : "muted"}
          />
          <StatCard
            label="Attendance Today"
            num={dash(rosterTotal ? `${attPct}%` : "—")}
            delta={rosterTotal ? <><Users /> {presentToday} of {rosterTotal} present</> : <><Users /> No session today</>}
            deltaClass="muted"
          />
          <StatCard
            label="Open Tasks"
            num={dash(openTasks.length)}
            delta={overdueCount > 0 ? <><AlertTriangle />{overdueCount} overdue</> : <><Check /> On track</>}
            deltaClass={overdueCount > 0 ? "warn" : "muted"}
            className={overdueCount > 0 ? "is-warn" : undefined}
          />
          <StatCard
            label="Document Alerts"
            num={dash(docAlertParticipants.length)}
            delta={docAlertParticipants.length > 0 ? <><AlertCircle /> Need attention</> : <><Check /> All clear</>}
            deltaClass={docAlertParticipants.length > 0 ? "danger" : "muted"}
            className={docAlertParticipants.length > 0 ? "is-danger" : undefined}
          />
        </div>

        {/* row 2: alerts + events */}
        <div className="adm-row2">
          <Widget id="alerts-heading" title="Alerts" icon={<AlertTriangle className="ico ico--warning" />} linkText="View all" linkHref="/students">
            {alertError && <div role="alert" style={{ padding: "6px 0", fontSize: 12, color: "var(--danger)" }}>{alertError}</div>}
            {loading ? <SkeletonList rows={3} /> : (
              <div ref={alertsBox} tabIndex={-1} style={{ outline: "none" }}>
                <span className="sr-only" role="status">{alertSaid}</span>
                {alerts.length ? (
                  <AlertList items={allAlerts ? alerts : alerts.slice(0, alertRows)} onDismiss={(a) => setAlertHidden(a, true)} busy={alertBusy} />
                ) : (
                  <EmptyRow text={dismissed.length ? "No other alerts" : "No open alerts"} />
                )}
                {(alerts.length > alertRows || dismissed.length > 0) && (
                  <div className="widget-foot">
                    {alerts.length > alertRows && (
                      <button type="button" aria-expanded={allAlerts} onClick={() => setAllAlerts((v) => !v)}>
                        {allAlerts ? "Show fewer" : `Show ${alerts.length - alertRows} more`}
                      </button>
                    )}
                    {dismissed.length > 0 && (
                      <button type="button" aria-expanded={showDismissed} onClick={() => setShowDismissed((v) => !v)}>
                        {dismissed.length} dismissed · {showDismissed ? "Hide" : "Show"}
                      </button>
                    )}
                  </div>
                )}
                {showDismissed && dismissed.map((a) => (
                  <div className="alert-row is-dismissed" key={a.key}>
                    <div className="body">
                      <div className="txt">{a.txt}</div>
                      <div className="sub">Dismissed until {shortDate(a.hiddenUntil)}, only for you</div>
                    </div>
                    <button type="button" className="ss-btn" disabled={alertBusy} onClick={() => setAlertHidden(a, false)}
                      aria-label={`Bring back: ${a.txt}`}>
                      Bring back
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Widget>

          <Widget id="events-heading" title="Upcoming Events" icon={<Calendar className="ico ico--primary" />} linkText="Calendar" linkHref="/calendar">
            {loading ? (
              <SkeletonList rows={3} />
            ) : upcoming.length ? (
              <div>
                {upcoming.map((e) => (
                  <div className="event-row" key={e.key}>
                    <div className="event-date">
                      <span className="d">{e.d}</span>
                      <span className="m">{e.month}</span>
                    </div>
                    <div className="body">
                      <div className="title">{e.title}</div>
                      <div className="meta">
                        {e.dotColor && <span className="ss-dot" aria-hidden="true" style={{ background: e.dotColor }} />}
                        {e.meta}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyRow text="No upcoming events" />
            )}
          </Widget>
        </div>

        {/* row 3: pipeline + tasks + onboarding */}
        <div className="adm-row3">
          <Widget id="pipeline-heading" title="Star Pipeline" icon={<GitBranch className="ico ico--primary" />}>
            {loading ? <SkeletonList rows={3} /> : pipeline.length ? <PipelineList items={pipeline} /> : <EmptyRow text="No stars yet" />}
          </Widget>

          <Widget id="tasks-heading" title={showMine ? "My Tasks" : "Open Tasks"} icon={<CheckSquare className="ico ico--primary" />}
            linkText="View all" linkHref={showMine ? "/tasks?view=my" : "/tasks?view=project"}>
            {!loading && myStaffId !== null && (
              <div className="seg" role="group" aria-label="Whose tasks" style={{ marginTop: "var(--space-3)" }}>
                <button type="button" className={showMine ? "is-active" : ""} aria-pressed={showMine} onClick={() => setEveryonesTasks(false)}>Mine ({myTasks.length})</button>
                <button type="button" className={showMine ? "" : "is-active"} aria-pressed={!showMine} onClick={() => setEveryonesTasks(true)}>Everyone&apos;s ({openTasks.length})</button>
              </div>
            )}
            {taskError && (
              <div style={{ padding: "6px 0", fontSize: 12, color: "var(--danger)" }}>{taskError}</div>
            )}
            {loading ? (
              <SkeletonList rows={3} />
            ) : taskItems.length ? (
              <TasksList items={taskItems} onComplete={completeTask} completingId={completingId} />
            ) : (
              <EmptyRow text={showMine ? "Nothing assigned to you right now" : "No open tasks"} />
            )}
          </Widget>

          {/* Onboarding completion is admin-only (client rule). */}
          {isAdmin && (
            <Widget id="onboard-heading" title="Staff Onboarding" icon={<UserCheck className="ico ico--primary" />}>
              {loading ? <SkeletonList rows={3} /> : staffItems.length ? <StaffList items={staffItems} /> : <EmptyRow text="No staff yet" />}
            </Widget>
          )}
        </div>

        {/* attendance today by program */}
        <Widget id="attendance-heading" title="Attendance Today by Program" icon={<BarChart3 className="ico ico--primary" />} bodyClass="widget-body--padded">
          {loading ? (
            <SkeletonList rows={3} />
          ) : chartColumns.length ? (
            <BarChart columns={chartColumns} />
          ) : (
            <EmptyRow text="No attendance recorded today" />
          )}
        </Widget>
      </div>

      {addOpen && (
        <AddParticipantModal
          programs={programs}
          onClose={() => setAddOpen(false)}
          onCreated={(created) => router.push(`/students/${created.id}`)}
        />
      )}
    </div>
  );
}
