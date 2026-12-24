"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { daysUntil, parseLocalDate } from "@/lib/format";
import { daysLabel, parseDays } from "@/lib/classDays";
import { useAuth } from "@/lib/auth/AuthProvider";
import { Skeleton } from "../components/Skeleton";
import BulkActionsBar from "../components/BulkActionsBar";
import {
  UserPlus,
  FileText,
  Download,
  AlertTriangle,
  AlertCircle,
  CalendarDays,
  Search,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Clock,
  Check,
  CheckCircle2,
  MinusCircle,
  ShieldAlert,
  FileX,
  type LucideIcon,
  Upload,
} from "lucide-react";
import { useMyPrograms, useParticipants, usePrograms } from "@/lib/api/hooks";
import { auditApi } from "@/lib/api/audit";
import LoadError from "@/app/components/LoadError";
import AddParticipantModal from "../components/AddParticipantModal";
import ImportStarsModal from "../components/ImportStarsModal";
import ProgramPills from "../components/ProgramPills";
import { programTint } from "@/lib/programColor";
import { raisesRenewalAlerts } from "@/lib/starStatus";
import type {
  ParticipantDetailDto,
  ParticipantSummaryDto,
  ProgramSummaryDto,
} from "@/lib/types/api";

// ── Types ─────────────────────────────────────────────────────────────────────

type Status = "active" | "prospective" | "attention" | "former" | "authpending" | "inquiry" | "notinterested";
type AlertKind = "expiring" | "overdue" | "missing";
type StatusTab = "all" | Status;
type SortKey = "name" | "att" | "start";

const STATUS_BADGE: Record<Status, { cls: string; icon: LucideIcon; label: string }> = {
  active:      { cls: "is-active",      icon: CheckCircle2, label: "Active" },
  prospective: { cls: "is-prospective", icon: Clock,        label: "Prospective" },
  attention:   { cls: "is-attention",   icon: AlertCircle,  label: "Needs attention" },
  former:      { cls: "is-former",      icon: MinusCircle,  label: "Former" },
  authpending: { cls: "is-authpending", icon: ShieldAlert,  label: "Auth pending" },
  inquiry:     { cls: "is-inquiry",     icon: Search,       label: "Inquiry" },
  notinterested: { cls: "is-notinterested", icon: MinusCircle, label: "Not interested" },
};

const ALERT_ICON: Record<AlertKind, { icon: LucideIcon; cls: string }> = {
  expiring: { icon: AlertTriangle, cls: "ai-expiring" },
  overdue:  { icon: Clock,         cls: "ai-overdue" },
  missing:  { icon: FileX,         cls: "ai-missing" },
};

type Student = {
  id: string;
  init: string;
  /** The full name, as typed; the CSV exports this. */
  nm: string;
  preferred: string;
  /** What the list shows and sorts by: preferred name first. */
  display: string;
  birthYear: string;
  progId: string;
  progName: string;
  status: Status;
  alerts: AlertKind[];
  /** Null = nothing marked yet, which is not 0%. */
  att: number | null;
  sc: string;
  start: string;
  startRaw: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  referralSource: string;
  tShirtSize: string;
  authExpiry: string;
  ippExpiry: string;
  dob: string;
  allergies: string;
  /** Dual enrolment: the star's second program, "" when none. */
  secondaryProgId: string;
  secondaryProgName: string;
  /** "Mon / Wed" in each program. "" when they come every class day. */
  days: string;
  secondaryDays: string;
  /** Their program changed its days, so theirs aren't used until someone picks again. */
  oldDaysIn: string[];
  emergencyContacts: string;
};

// ── View state persistence ────────────────────────────────────────────────────
// Opening a star and coming back used to land on page 1 with the filters reset, because
// everything lived in component state. The view now survives in sessionStorage for the tab's
// lifetime: back from a profile (or from anywhere) returns to the same page, filter, sort and
// search. Session-scoped on purpose — a fresh tab starts clean.

const VIEW_KEY = "stars-list-view";

type ViewState = {
  statusTab: StatusTab;
  /** Program id, or null for all. */
  programFilter: string | null;
  alertsOnly: boolean;
  query: string;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  page: number;
  rowsPerPage: number;
};

// Active stars by default (client ask, Sep 2026); the tabs widen it.
const DEFAULT_VIEW: ViewState = {
  statusTab: "active", programFilter: null, alertsOnly: false, query: "",
  sortKey: "name", sortDir: "asc", page: 1, rowsPerPage: 10,
};

const STATUS_TABS: readonly StatusTab[] = ["all", "active", "prospective", "attention", "former", "authpending", "inquiry", "notinterested"];
const ROWS_PER_PAGE_OPTIONS = [10, 25, 50] as const;

/** Reads the saved view, validating every field — a stale or hand-edited value falls back to the default. */
function loadView(): ViewState {
  if (typeof window === "undefined") return DEFAULT_VIEW;
  try {
    const raw = window.sessionStorage.getItem(VIEW_KEY);
    if (!raw) return DEFAULT_VIEW;
    const v = JSON.parse(raw) as Partial<ViewState>;
    return {
      statusTab: STATUS_TABS.includes(v.statusTab as StatusTab) ? (v.statusTab as StatusTab) : DEFAULT_VIEW.statusTab,
      programFilter: typeof v.programFilter === "string" && v.programFilter ? v.programFilter : null,
      alertsOnly: v.alertsOnly === true,
      query: typeof v.query === "string" ? v.query : "",
      sortKey: v.sortKey === "att" || v.sortKey === "start" ? v.sortKey : "name",
      sortDir: v.sortDir === "desc" ? "desc" : "asc",
      page: Number.isInteger(v.page) && (v.page as number) >= 1 ? (v.page as number) : 1,
      rowsPerPage: (ROWS_PER_PAGE_OPTIONS as readonly number[]).includes(v.rowsPerPage as number) ? (v.rowsPerPage as number) : DEFAULT_VIEW.rowsPerPage,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

// ── DTO → local type ──────────────────────────────────────────────────────────

function classDaysIn(dto: ParticipantSummaryDto, programId: string | null): string {
  const d = dto.programDays.find((x) => x.programId === programId);
  return d && !d.ignored ? daysLabel(parseDays(d.days)) : "";
}

const EVERY_DAY = "Every class day";
/** For the export: "Mon / Wed", or "MJC (Mon / Wed); Pathways (Every class day)" when they are in two programs. */
const classDaysText = (s: Student): string =>
  s.secondaryProgId ? `${s.progName} (${s.days || EVERY_DAY}); ${s.secondaryProgName} (${s.secondaryDays || EVERY_DAY})` : s.days || EVERY_DAY;

function dtoToStudent(dto: ParticipantSummaryDto): Student {
  const d = parseLocalDate(dto.startDate);
  const startLabel = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  return {
    id: dto.id,
    init: dto.initials,
    nm: dto.fullName,
    preferred: dto.preferredName ?? "",
    display: dto.displayName,
    birthYear: dto.birthYear ? `b. ${dto.birthYear}` : "—",
    progId: dto.programId,
    progName: dto.programName,
    status: dto.status.toLowerCase() as Status,
    alerts: buildAlerts(dto),
    att: dto.attendanceRatePct,
    sc: dto.serviceCoordinator ?? "—",
    start: startLabel,
    startRaw: dto.startDate,
    guardianName: dto.guardianName ?? "",
    guardianPhone: dto.guardianPhone ?? "",
    guardianEmail: dto.guardianEmail ?? "",
    referralSource: dto.referralSource ?? "",
    tShirtSize: dto.tShirtSize ?? "",
    authExpiry: dto.authorizationExpiry ?? "",
    ippExpiry: dto.ippExpiry ?? "",
    dob: dto.dateOfBirth ?? "",
    allergies: dto.allergies ? `${dto.allergies}${dto.allergyAnaphylactic ? " *" : ""}` : "",
    secondaryProgId: dto.secondaryProgramId ?? "",
    secondaryProgName: dto.secondaryProgramName ?? "",
    days: classDaysIn(dto, dto.programId),
    secondaryDays: classDaysIn(dto, dto.secondaryProgramId),
    // Only the statuses that are on a register: a former star's days bother nobody.
    oldDaysIn: ["Active", "Attention", "AuthPending"].includes(dto.status) ? dto.programDays.filter((d) => d.ignored).map((d) => d.programId) : [],
    emergencyContacts: (dto.emergencyContacts ?? []).join("; "),
  };
}

function buildAlerts(dto: ParticipantSummaryDto): AlertKind[] {
  const alerts: AlertKind[] = dto.hasDocAlerts ? ["expiring"] : [];
  if (!raisesRenewalAlerts(dto.status)) return alerts;
  // POS authorization or IPP expiring within a month (or already expired) surfaces as an alert.
  for (const iso of [dto.authorizationExpiry, dto.ippExpiry]) {
    const days = daysUntil(iso);
    if (days !== null && days < 0 && !alerts.includes("overdue")) alerts.push("overdue");
    else if (days !== null && days <= 31 && days >= 0 && !alerts.includes("expiring")) alerts.push("expiring");
  }
  return alerts;
}

const STARS_CSV_FILENAME = "stars.csv";

/** Builds and downloads the CSV. Returns the number of DATA rows, for the audit report. */
function exportCsv(rows: Student[]): number {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = ["Name", "Preferred name", "DOB", "Birth year", "Program", "Also enrolled in", "Class days", "Status", "Alerts", "Attendance %", "Service coordinator", "Started", "Guardian", "Guardian phone", "Guardian email", "Emergency contacts", "Referral source", "T-shirt size", "POS expiry", "IPP expiry", "Allergies (* = anaphylactic)"];
  const lines = rows.map((s) =>
    [s.nm, s.preferred, s.dob, s.birthYear, s.progName, s.secondaryProgName, classDaysText(s), STATUS_BADGE[s.status]?.label ?? s.status, s.alerts.join("; ") || "none", s.att ?? "", s.sc, s.startRaw, s.guardianName, s.guardianPhone, s.guardianEmail, s.emergencyContacts, s.referralSource, s.tShirtSize, s.authExpiry, s.ippExpiry, s.allergies]
      .map(esc)
      .join(",")
  );
  const blob = new Blob([[header.map(esc).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = STARS_CSV_FILENAME;
  a.click();
  URL.revokeObjectURL(url);
  return rows.length;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function StudentsPage() {
  // Cached + shared across pages via React Query (#34).
  const { isAdmin, canManage } = useAuth();
  const participantsQ = useParticipants();
  const programsQ = usePrograms();
  const loading = participantsQ.isPending || programsQ.isPending;
  const data = useMemo(() => (participantsQ.data ?? []).map(dtoToStudent), [participantsQ.data]);
  const programs: ProgramSummaryDto[] = useMemo(() => programsQ.data ?? [], [programsQ.data]);
  // Program colours come from each program's colorHex — slug classes miss programs created on
  // the Programs page (e.g. `pathways:-manteca`).
  const colorById = useMemo(() => new Map(programs.map((p) => [p.id, p.colorHex])), [programs]);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [auditWarning, setAuditWarning] = useState<string | null>(null);
  const [madeFormer, setMadeFormer] = useState<string[]>([]);
  // Read from the list, so someone set back to Active, or removed, drops out of the message.
  const nowFormer = data.filter((d) => madeFormer.includes(d.id) && d.status === "former");
  /** "Added X as Prospective — View profile", after a create from this page. */
  const [created, setCreated] = useState<{ id: string; name: string; statusLabel: string } | null>(null);

  // Restored once, on mount. This page never renders on the server (AuthGuard waits for the
  // session), so reading sessionStorage in the initializer cannot mismatch a server render.
  const [initialView] = useState<ViewState>(loadView);

  // filters
  const [statusTab, setStatusTab] = useState<StatusTab>(initialView.statusTab);
  const [programFilter, setProgramFilter] = useState<string | null>(initialView.programFilter);
  const [alertsOnly, setAlertsOnly] = useState(initialView.alertsOnly);
  const [query, setQuery] = useState(initialView.query);
  const [oldDaysOnly, setOldDaysOnly] = useState(false);

  // sorting + paging + selection
  const [sortKey, setSortKey] = useState<SortKey>(initialView.sortKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initialView.sortDir);
  const [page, setPage] = useState(initialView.page);
  const [rowsPerPage, setRowsPerPage] = useState<number>(initialView.rowsPerPage);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    const view: ViewState = { statusTab, programFilter, alertsOnly, query, sortKey, sortDir, page, rowsPerPage };
    try { window.sessionStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* private mode or quota — the view just won't persist */ }
  }, [statusTab, programFilter, alertsOnly, query, sortKey, sortDir, page, rowsPerPage]);

  const counts = {
    all:         data.length,
    active:      data.filter((d) => d.status === "active").length,
    prospective: data.filter((d) => d.status === "prospective").length,
    attention:   data.filter((d) => d.status === "attention").length,
    former:      data.filter((d) => d.status === "former").length,
    authpending: data.filter((d) => d.status === "authpending").length,
    inquiry: data.filter((d) => d.status === "inquiry").length,
    notinterested: data.filter((d) => d.status === "notinterested").length,
  };

  // Only for those who can pick new days: a teacher can't, so it would ask for something they can't do.
  // Nor can a coordinator for a program they aren't on.
  const myPrograms = useMyPrograms().data;
  const daysToCheck = useMemo(() => {
    const mine = new Set(canManage ? myPrograms?.map((p) => p.id) : []);
    return new Set(data.filter((d) => d.oldDaysIn.some((id) => mine.has(id))).map((d) => d.id));
  }, [data, myPrograms, canManage]);
  const oldDaysCount = daysToCheck.size;
  // Once the last one is fixed its button is gone, so the filter must not go on hiding everyone.
  const showOldDays = oldDaysOnly && oldDaysCount > 0;
  const alertStudentCount = data.filter((d) => d.alerts.length > 0).length;

  // Existing coordinators, for quick-pick when bulk-assigning.
  const coordinators = useMemo(
    () =>
      Array.from(
        new Set((participantsQ.data ?? []).map((p) => p.serviceCoordinator).filter((c): c is string => !!c && c !== "—"))
      ).sort((a, b) => a.localeCompare(b)),
    [participantsQ.data]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = data.filter((d) => {
      if (showOldDays && !daysToCheck.has(d.id)) return false;
      if (statusTab !== "all" && d.status !== statusTab) return false;
      // A program pill matches stars in it as their main OR their second program.
      if (programFilter !== null && d.progId !== programFilter && d.secondaryProgId !== programFilter) return false;
      if (alertsOnly && d.alerts.length === 0) return false;
      if (q && !d.display.toLowerCase().includes(q) && !d.nm.toLowerCase().includes(q) && !d.progName.toLowerCase().includes(q) && !d.secondaryProgName.toLowerCase().includes(q) && !d.sc.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (sortKey === "att") return a.att === null || b.att === null ? Number(a.att === null) - Number(b.att === null) : (a.att - b.att) * dir;
      if (sortKey === "start") return a.startRaw.localeCompare(b.startRaw) * dir;
      return a.display.localeCompare(b.display) * dir;
    });
    return rows;
  }, [data, statusTab, programFilter, alertsOnly, showOldDays, daysToCheck, query, sortKey, sortDir]);

  // Filters can shrink the result set below the current page — clamp when reading.
  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageRows = filtered.slice(pageStart, pageStart + rowsPerPage);

  const allVisibleSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir(key === "att" ? "desc" : "asc"); }
  }

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) pageRows.forEach((r) => next.delete(r.id));
      else pageRows.forEach((r) => next.add(r.id));
      return next;
    });
  }

  function resetPageAnd<T>(setter: (v: T) => void) {
    return (v: T) => { setter(v); setPage(1); };
  }

  const setTab = resetPageAnd(setStatusTab);
  const setProg = resetPageAnd(setProgramFilter);
  const setAlerts = resetPageAnd(setAlertsOnly);
  const setSearch = resetPageAnd(setQuery);

  /**
   * After Add star: show the list the new star is actually in. The modal defaults to Prospective
   * while this page opens on Active, so a new star seemed to vanish on close, which invites
   * adding it again (DG's "Add star not working", Oct 2026).
   */
  function handleCreated(star: ParticipantDetailDto) {
    const status = star.status.toLowerCase() as Status;
    const known = STATUS_TABS.includes(status);
    setStatusTab(known ? status : "all");
    setProgramFilter(null);
    setAlertsOnly(false);
    setOldDaysOnly(false);
    setQuery("");
    setPage(1);
    setCreated({
      id: star.id,
      name: star.displayName,
      statusLabel: known ? STATUS_BADGE[status].label : star.status,
    });
  }

  const exportRows = selected.size > 0 ? filtered.filter((r) => selected.has(r.id)) : filtered;

  /**
   * Download, then report what left the building.
   *
   * This is the most sensitive export in the product — the columns include DOB, guardian name,
   * phone and email, POS/IPP expiry and allergies with the anaphylactic marker — and the button
   * has no admin gate, so any Staff account can use it. The server never sees the file, because
   * the CSV is built here from rows the page already holds.
   *
   * The server-side participant.list row is NOT a substitute: it fires per FETCH, and React
   * Query caches for 60 seconds with no refetch on focus. Somebody opening this page once and
   * exporting twenty differently-filtered CSVs produced exactly one row, with no count, no file
   * name, and nothing to say twenty files had been made.
   *
   * Ordering and failure handling follow the Reports page: the file is saved first (blocking
   * would withhold data the browser demonstrably already has — the earlier fetch was the
   * disclosure), and a failed report raises a non-blocking banner rather than vanishing, so
   * "never happened" and "happened but went unrecorded" do not look identical.
   */
  async function handleExport() {
    const rowCount = exportCsv(exportRows);
    try {
      await auditApi.recordExport({
        exportKind: "stars-detail",
        rowCount,
        fileName: STARS_CSV_FILENAME,
        // Filter description and selection size only — never a child's name. This string lands
        // verbatim in audit metadata, which is read by more people than the roster is.
        scope: selected.size > 0 ? `${selected.size} selected` : filterSummary,
      });
      setAuditWarning(null);
    } catch {
      setAuditWarning(
        `“${STARS_CSV_FILENAME}” (${rowCount} Stars, including dates of birth, guardian contacts and allergies) downloaded, but it could not be recorded in the audit log.`
      );
    }
  }

  const sortCaret = (col: SortKey) =>
    sortKey === col ? (
      <span className="caret">{sortDir === "asc" ? <ChevronUp /> : <ChevronDown />}</span>
    ) : (
      <span className="caret" style={{ opacity: 0.35 }}><ChevronDown /></span>
    );

  const ariaSort = (col: SortKey): "ascending" | "descending" | "none" =>
    sortKey === col ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  // Sortable header: the label is a real <button> so it's reachable and
  // operable by keyboard; aria-sort tells assistive tech the current order.
  const sortableTh = (col: SortKey, label: string) => (
    <th className="sortable" aria-sort={ariaSort(col)}>
      <button type="button" className="th-sort" onClick={() => toggleSort(col)}>
        {label} {sortCaret(col)}
      </button>
    </th>
  );

  const filterSummary = [
    statusTab === "all" ? "All statuses" : STATUS_BADGE[statusTab].label,
    programFilter === null ? "all programs" : programs.find((p) => p.id === programFilter)?.name ?? "one program",
    ...(alertsOnly ? ["alerts only"] : []),
    ...(showOldDays ? ["class days to check"] : []),
  ].join(" · ");

  const TAB_DEFS: { key: StatusTab; cls: string; label: string; count: number }[] = [
    { key: "all",         cls: "",      label: "All Stars",       count: counts.all },
    { key: "active",      cls: "green", label: "Active",          count: counts.active },
    { key: "inquiry",     cls: "amber", label: "Inquiry",         count: counts.inquiry },
    { key: "prospective", cls: "amber", label: "Prospective",     count: counts.prospective },
    { key: "authpending", cls: "blue",  label: "Auth Pending",    count: counts.authpending },
    { key: "attention",   cls: "red",   label: "Needs Attention", count: counts.attention },
    { key: "former",      cls: "gray",  label: "Former",          count: counts.former },
    { key: "notinterested", cls: "gray", label: "Not Interested", count: counts.notinterested },
  ];

  return (
    <div className="adm-main">
      <div className="adm-topbar">
        <div className="titles">
          <h1>Stars</h1>
        </div>
        <div className="right">
          {/* Both POSTs need ManagementWrite. Shown to teachers, they 403'd and the modal said
              "check that the backend is running" — so the button is hidden instead. */}
          {canManage && (
            <>
              <button className="ss-btn ss-btn-primary" type="button" onClick={() => setModalOpen(true)}>
                <UserPlus className="ss-btn-icon" />
                Add star
              </button>
              <button className="ss-btn" type="button" onClick={() => setImportOpen(true)} title="Bulk-add stars from a CSV spreadsheet">
                <Upload className="ss-btn-icon" />
                Import
              </button>
            </>
          )}
          <button
            className="ss-btn"
            type="button"
            onClick={handleExport}
            disabled={loading || filtered.length === 0}
          >
            <Download className="ss-btn-icon" />
            Export{selected.size > 0 ? ` (${selected.size})` : ""}
          </button>
        </div>
      </div>

      <div className="adm-content">
        {created && (
          <div
            className="ss-alert"
            role="status"
            style={{ background: "var(--success-fill)", color: "var(--success-text)" }}
          >
            <CheckCircle2 />
            <span className="ss-alert-text">
              Added <strong>{created.name}</strong> as {created.statusLabel}
              {" — "}
              <Link href={`/students/${created.id}`} style={{ color: "inherit", fontWeight: 500, textDecoration: "underline" }}>
                View profile
              </Link>
            </span>
            <button
              className="ss-alert-action"
              type="button"
              aria-label={`Dismiss the notice about ${created.name}`}
              style={{ background: "none", border: "none", cursor: "pointer", padding: "0 8px", minHeight: 34, font: "inherit", color: "inherit" }}
              onClick={() => setCreated(null)}
            >
              Dismiss
            </button>
          </div>
        )}
        {auditWarning && (
          <div className="ss-alert is-warning">
            <AlertTriangle />
            <span className="ss-alert-text">
              <strong>Export not recorded in the audit log</strong> — {auditWarning}
            </span>
            <button
              className="ss-alert-action"
              type="button"
              style={{ background: "none", border: "none", cursor: "pointer", padding: 0, font: "inherit" }}
              onClick={() => setAuditWarning(null)}
            >
              Dismiss
            </button>
          </div>
        )}
        {/* stat tabs */}
        <div className="stat-tabs">
          {TAB_DEFS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`stat-tab ${t.cls}${statusTab === t.key ? " is-active" : ""}`.trim()}
              onClick={() => setTab(t.key)}
              aria-pressed={statusTab === t.key}
            >
              <span className="num">{t.count}</span>
              <span className="label">{t.label}</span>
            </button>
          ))}
        </div>

        {/* alert banner */}
        {alertStudentCount > 0 && !alertsOnly && (
          <div className="ss-alert is-danger">
            <AlertTriangle />
            <span className="ss-alert-text">
              <strong>{alertStudentCount} star{alertStudentCount > 1 ? "s" : ""} require action</strong> — expiring authorization, missing intake docs, or overdue follow-up.
            </span>
            <button
              className="ss-alert-action"
              type="button"
              style={{ background: "none", border: "none", cursor: "pointer", padding: 0, font: "inherit" }}
              onClick={() => setAlerts(true)}
            >
              View all alerts →
            </button>
          </div>
        )}

        {/* filter bar */}
        <div className="filter-bar">
          {/* Status filter on the table itself (client ask): Active by default, Former and
              the rest a pick away. Bound to the same state as the tiles above. */}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--fg-tertiary)" }}>
            Status
            <select
              value={statusTab}
              onChange={(e) => setTab(e.target.value as StatusTab)}
              aria-label="Filter stars by status"
              style={{ border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)", padding: "6px 8px", fontSize: 12, color: "var(--fg)", background: "var(--surface)", outline: "none" }}
            >
              {TAB_DEFS.map((t) => (
                <option key={t.key} value={t.key}>{t.key === "all" ? "All statuses" : t.label} ({t.count})</option>
              ))}
            </select>
          </label>
          <span className="sep" />
          <ProgramPills programs={programs} value={programFilter} onChange={setProg} allLabel="All" compact />
          <span className="sep" />
          <button
            type="button"
            className="ss-chip"
            style={
              alertsOnly
                ? { cursor: "pointer", background: "var(--danger-fill)", color: "var(--danger-text)", borderColor: "var(--danger-border)" }
                : { cursor: "pointer" }
            }
            onClick={() => setAlerts(!alertsOnly)}
            aria-pressed={alertsOnly}
          >
            <AlertCircle style={{ width: 12, height: 12 }} />
            Alerts only
            {alertsOnly && <Check style={{ width: 12, height: 12 }} />}
          </button>
          {oldDaysCount > 0 && (
            <button
              type="button"
              className="ss-chip"
              title="Their program changed its days, so theirs aren't used until someone picks again"
              style={showOldDays
                ? { cursor: "pointer", background: "var(--warning-fill)", color: "var(--warning-text)", borderColor: "var(--warning-border)" }
                : { cursor: "pointer" }}
              onClick={() => {
                // They can be in any status or program, so this shows all of them, not what the other filters leave.
                if (!showOldDays) { setStatusTab("all"); setProgramFilter(null); setAlertsOnly(false); setQuery(""); }
                setOldDaysOnly(!showOldDays);
                setPage(1);
              }}
              aria-pressed={showOldDays}
            >
              <CalendarDays style={{ width: 12, height: 12 }} aria-hidden="true" />
              Check class days ({oldDaysCount})
              {showOldDays && <Check style={{ width: 12, height: 12 }} aria-hidden="true" />}
            </button>
          )}
          <div className="search">
            <Search />
            <input
              type="text"
              placeholder="Search stars…"
              value={query}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* bulk actions — appear once rows are selected */}
        {selected.size > 0 && (
          <BulkActionsBar
            ids={[...selected]}
            programsOf={(id) => { const d = data.find((x) => x.id === id); return d ? [d.progId, d.secondaryProgId].filter(Boolean) : []; }}
            programs={programs}
            coordinators={coordinators}
            isAdmin={isAdmin}
            canManage={canManage}
            onClear={() => setSelected(new Set())}
            onMadeFormer={(ids) => setMadeFormer((before) => [...new Set([...before, ...ids])])}
          />
        )}
        {nowFormer.length > 0 && (
          <div className="ss-alert is-info" role="status">
            <FileText />
            <span className="ss-alert-text">
              {nowFormer.length === 1 ? "1 star is" : `${nowFormer.length} stars are`} now Former.{" "}
              {isAdmin ? `Save an exit report ${nowFormer.length === 1 ? "" : "for each "}while the details are fresh (opens in a new tab): ` : "Ask an admin to save their exit reports."}
              {isAdmin && nowFormer.map((d, i) => (
                <span key={d.id}>{i > 0 && ", "}<Link href={`/reports?star=${d.id}&kind=exit`} target="_blank" rel="noopener" style={{ color: "inherit", textDecoration: "underline" }}>{d.display}</Link></span>
              ))}
            </span>
            <button className="ss-alert-action rpt-dismiss" type="button" onClick={() => setMadeFormer([])}>Dismiss</button>
          </div>
        )}

        {/* data table */}
        <div className="tbl-card">
          <div className="tbl-scroll">
            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <button
                      type="button"
                      className={`chk${allVisibleSelected ? " is-checked" : ""}`}
                      aria-label={allVisibleSelected ? "Deselect all on this page" : "Select all on this page"}
                      onClick={toggleAllVisible}
                    />
                  </th>
                  {sortableTh("name", "Star")}
                  <th>Program</th>
                  <th>Status</th>
                  <th>Alerts</th>
                  {sortableTh("att", "Attendance")}
                  <th>Service Coord</th>
                  {sortableTh("start", "Started")}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: rowsPerPage }, (_, i) => (
                    <tr key={`sk-${i}`}>
                      <td><Skeleton w={14} h={14} r={3} /></td>
                      <td>
                        <div className="cell-student">
                          <Skeleton w={28} h={28} circle />
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <Skeleton w={130} h={11} />
                            <Skeleton w={54} h={9} />
                          </div>
                        </div>
                      </td>
                      <td><Skeleton w={90} h={11} /></td>
                      <td><Skeleton w={72} h={18} r={10} /></td>
                      <td><Skeleton w={16} h={11} /></td>
                      <td><Skeleton w={80} h={11} /></td>
                      <td><Skeleton w={70} h={11} /></td>
                      <td><Skeleton w={60} h={11} /></td>
                    </tr>
                  ))
                ) : participantsQ.isError ? (
                  <tr>
                    <td colSpan={8}>
                      <LoadError
                        title="Couldn't load stars"
                        error={participantsQ.error}
                        onRetry={() => participantsQ.refetch()}
                      />
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: "40px 0", color: "var(--fg-tertiary)", fontSize: 13 }}>
                      {data.length > 0
                        ? "No stars match the current filters."
                        : isAdmin
                          ? "No stars yet — add one to get started."
                          : "No stars in your programs yet. If you expect to see stars here, an admin needs to link your login to your staff record (Users page) and add you to your program (Programs page → Manage staff)."}
                    </td>
                  </tr>
                ) : pageRows.map((d) => {
                  const badge = STATUS_BADGE[d.status] ?? STATUS_BADGE.active;
                  const BadgeIcon = badge.icon;
                  const tint = programTint(colorById.get(d.progId));
                  return (
                    <tr key={d.id}>
                      <td>
                        <button
                          type="button"
                          className={`chk${selected.has(d.id) ? " is-checked" : ""}`}
                          aria-label={`Select ${d.display}`}
                          onClick={() => toggleRow(d.id)}
                        />
                      </td>
                      <td>
                        <div className="cell-student">
                          <span className="ss-avatar sm" style={{ background: tint.fill, color: tint.text, border: `0.5px solid ${tint.border}` }}>
                            {d.init}
                          </span>
                          <div>
                            <Link href={`/students/${d.id}`} className="nm" style={{ color: "inherit", textDecoration: "none" }}>
                              {d.display}
                            </Link>
                            <div className="dob">{d.birthYear}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="cell-prog" style={{ flexWrap: "wrap" }}>
                          <span className="ss-dot" style={{ background: tint.accent }} aria-hidden="true" />
                          {d.progName}
                          {d.days && <span style={{ fontSize: 12, color: "var(--fg-secondary)", whiteSpace: "nowrap" }}>{d.days}</span>}
                          {/* Second program: its own dot AND the words "Also in", so it never
                              reads by colour alone. */}
                          {d.secondaryProgName && (
                            <span
                              title={`Also enrolled in ${d.secondaryProgName} (second program)`}
                              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "1px 8px", borderRadius: "var(--r-pill)", border: "0.5px solid var(--border)", fontSize: 11, color: "var(--fg-secondary)", whiteSpace: "nowrap" }}
                            >
                              <span className="ss-dot" style={{ background: programTint(colorById.get(d.secondaryProgId)).accent }} aria-hidden="true" />
                              Also in {d.secondaryProgName}{d.secondaryDays && ` · ${d.secondaryDays}`}
                            </span>
                          )}
                        </span>
                        {daysToCheck.has(d.id) && (
                          <div title="Their program changed its days, so theirs aren't used until someone picks again"
                            style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 3, fontSize: 12, color: "var(--warning-text)" }}>
                            <AlertTriangle style={{ width: 12, height: 12, flexShrink: 0 }} aria-hidden="true" />Check class days
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`ss-badge ${badge.cls}`}>
                          <BadgeIcon />
                          {badge.label}
                        </span>
                      </td>
                      <td>
                        {d.alerts.length ? (
                          <span className="alert-icons">
                            {d.alerts.map((a) => {
                              const Ai = ALERT_ICON[a].icon;
                              return <Ai key={a} className={ALERT_ICON[a].cls} />;
                            })}
                          </span>
                        ) : (
                          <span className="ss-meta" style={{ color: "var(--fg-tertiary)" }}>—</span>
                        )}
                      </td>
                      <td>
                        {d.att !== null ? (
                          <span className="att-mini">
                            <span className="ss-progress">
                              <span className="ss-progress-fill" style={{ width: `${d.att}%`, background: tint.accent }} />
                            </span>
                            <span className="pct">{d.att}%</span>
                          </span>
                        ) : (
                          <span className="ss-meta" style={{ color: "var(--fg-tertiary)" }}>—</span>
                        )}
                      </td>
                      <td className="ss-meta">{d.sc}</td>
                      <td className="ss-meta">{d.start}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="tbl-foot">
            <span className="info">
              Showing {filtered.length === 0 ? 0 : pageStart + 1}–{Math.min(pageStart + rowsPerPage, filtered.length)} of {filtered.length} star{filtered.length === 1 ? "" : "s"}
            </span>
            <span className="info">· {filterSummary}</span>
            {selected.size > 0 && <span className="info">· {selected.size} selected</span>}
            <div className="rpp">
              Rows per page
              <select
                value={rowsPerPage}
                onChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(1); }}
              >
                {ROWS_PER_PAGE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="pager">
              <button
                type="button"
                className="pg"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft style={{ width: 14, height: 14, opacity: currentPage <= 1 ? 0.35 : 1 }} />
              </button>
              {Array.from({ length: pageCount }, (_, i) => i + 1)
                .filter((n) => n === 1 || n === pageCount || Math.abs(n - currentPage) <= 1)
                .reduce<(number | "…")[]>((acc, n) => {
                  const prev = acc[acc.length - 1];
                  if (typeof prev === "number" && n - prev > 1) acc.push("…");
                  acc.push(n);
                  return acc;
                }, [])
                .map((n, i) =>
                  n === "…" ? (
                    <span key={`gap-${i}`} className="pg" style={{ cursor: "default" }}>…</span>
                  ) : (
                    <button
                      key={n}
                      type="button"
                      className={`pg${n === currentPage ? " is-active" : ""}`}
                      onClick={() => setPage(n)}
                    >
                      {n}
                    </button>
                  )
                )}
              <button
                type="button"
                className="pg"
                disabled={currentPage >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                aria-label="Next page"
              >
                <ChevronRight style={{ width: 14, height: 14, opacity: currentPage >= pageCount ? 0.35 : 1 }} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {importOpen && <ImportStarsModal onClose={() => setImportOpen(false)} />}
      {modalOpen && (
        <AddParticipantModal programs={programs} onClose={() => setModalOpen(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}
