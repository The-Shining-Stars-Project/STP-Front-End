"use client";

// Shared TanStack Query hooks (#34) — one place for cache keys and fetchers so pages
// stop re-implementing useState + useEffect + .catch(() => setX([])) per resource.
// Reference data (programs, staff, taxonomy) is cached for 60s across page navigations.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { auditApi } from "./audit";
import { programsApi } from "./programs";
import { participantsApi } from "./participants";
import { staffApi } from "./staff";
import { dashboardApi } from "./dashboard";
import { tasksApi } from "./tasks";
import { authApi } from "./auth";
import { reportsApi } from "./reports";
import { calendarApi } from "./calendar";
import { scriptsApi } from "./scripts";
import { taxonomyApi } from "./taxonomy";
import { volunteersApi } from "./volunteers";
import { bugReportsApi } from "./bugReports";
import type { AuditQueryParams } from "../types/api";

export const queryKeys = {
  programs: ["programs"] as const,
  myPrograms: ["programs", "mine"] as const,
  participants: ["participants"] as const,
  staff: ["staff"] as const,
  checklistTemplate: ["staff", "checklist-template"] as const,
  dashboard: ["dashboard"] as const,
  projects: ["projects"] as const,
  users: ["users"] as const,
  reports: (from: string | null, to: string | null) => ["reports", from, to] as const,
  absences: (from: string | null, to: string | null) => ["reports", "absences", from, to] as const,
  starReport: (id: string, from: string | null, to: string | null) => ["reports", "star", id, from, to] as const,
  calendarEvents: (month: number, year: number) => ["calendar-events", month, year] as const,
  scripts: ["scripts"] as const,
  objectiveAreas: ["taxonomy", "objective-areas"] as const,
  subSkills: ["taxonomy", "sub-skills"] as const,
  volunteers: ["volunteers"] as const,
  audit: (params: AuditQueryParams) => ["audit", params] as const,
  bugReports: ["bug-reports"] as const,
  bugReportCount: ["bug-reports", "open-count"] as const,
};

export const usePrograms = () =>
  useQuery({ queryKey: queryKeys.programs, queryFn: () => programsApi.getAll() });

export const useMyPrograms = () =>
  useQuery({ queryKey: queryKeys.myPrograms, queryFn: () => programsApi.getMine() });

export const useParticipants = () =>
  useQuery({ queryKey: queryKeys.participants, queryFn: () => participantsApi.getAll() });

export const useStaff = () =>
  useQuery({ queryKey: queryKeys.staff, queryFn: () => staffApi.getAll() });

export const useVolunteers = () =>
  useQuery({ queryKey: queryKeys.volunteers, queryFn: () => volunteersApi.getAll() });

export const useChecklistTemplate = () =>
  useQuery({ queryKey: queryKeys.checklistTemplate, queryFn: () => staffApi.getChecklistTemplate(), staleTime: 60_000 });

export const useDashboard = () =>
  useQuery({ queryKey: queryKeys.dashboard, queryFn: () => dashboardApi.get(), staleTime: 15_000 });

/** `refetchOnMount: "always"` asks again even when the saved list is recent (a link to a brand-new task). */
export const useProjects = (refetchOnMount: true | "always" = true) =>
  useQuery({ queryKey: queryKeys.projects, queryFn: () => tasksApi.getProjects(), refetchOnMount });

export const useUsers = (enabled = true) =>
  useQuery({ queryKey: queryKeys.users, queryFn: () => authApi.listUsers(), enabled });

/** Keeps the last figures on screen while new dates load; dim them with `isPlaceholderData`. */
export const useReports = (from: string | null, to: string | null) =>
  useQuery({ queryKey: queryKeys.reports(from, to), queryFn: () => reportsApi.get(from, to), placeholderData: keepPreviousData });

export const useAbsences = (from: string | null, to: string | null) =>
  useQuery({ queryKey: queryKeys.absences(from, to), queryFn: () => reportsApi.getAbsences(from, to), placeholderData: keepPreviousData });

/**
 * Never keeps the last star's report on screen: it would sit under the new star's name. Never reused
 * either: people fix a mark in another tab and come back, and what is saved has to include it.
 * Off while its tab is hidden: every load is an audited look at that star. Turned back on, it loads again.
 */
export const useStarReport = (id: string | null, from: string | null, to: string | null, showing: boolean) =>
  useQuery({
    queryKey: queryKeys.starReport(id ?? "", from, to), queryFn: () => reportsApi.getStar(id!, from, to), enabled: id !== null && showing,
    gcTime: 0, staleTime: 0, refetchOnWindowFocus: "always",
  });

export const useCalendarEvents = (month: number, year: number) =>
  useQuery({
    queryKey: queryKeys.calendarEvents(month, year),
    queryFn: () => calendarApi.getEvents(month, year),
  });

export const useScripts = () =>
  useQuery({ queryKey: queryKeys.scripts, queryFn: () => scriptsApi.getAll() });

// Sites + star groups + progress levels — near-static reference data.
export const useReferenceLists = () =>
  useQuery({ queryKey: ["reference-lists"], queryFn: () => taxonomyApi.getLists(), staleTime: 5 * 60_000 });

// The skills taxonomy is near-static reference data — cache it for 5 minutes.
export const useObjectiveAreas = () =>
  useQuery({ queryKey: queryKeys.objectiveAreas, queryFn: () => taxonomyApi.getObjectiveAreas(), staleTime: 5 * 60_000 });

export const useSubSkills = () =>
  useQuery({ queryKey: queryKeys.subSkills, queryFn: () => taxonomyApi.getSubSkills(), staleTime: 5 * 60_000 });

/**
 * Audit log search. Unlike everything else here the filters and page live in the key, so
 * each combination caches separately.
 *
 * `keepPreviousData` holds the current page on screen while the next one loads instead of
 * collapsing the table back to skeletons — which matters more here than elsewhere: reading
 * this log writes an audit.view row of its own, so a flicker that tempts an admin into
 * clicking again costs a spurious entry in the very table they are reading.
 *
 * `staleTime: 0` is set explicitly rather than left to the default, because the default here
 * is NOT zero: QueryProvider sets 60 seconds app-wide. Inheriting it meant an admin who
 * loaded /audit, stepped away to /users and came back within the minute saw a cached page —
 * so a refresh-token replay recorded in between simply was not there. An audit log is read to
 * check what just happened; a minute is the wrong amount of stale for that.
 */
export const useAuditEvents = (params: AuditQueryParams) =>
  useQuery({
    queryKey: queryKeys.audit(params),
    queryFn: () => auditApi.search(params),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

// Admin only: both 403 for everyone else, so callers pass `enabled` or sit behind proxy.ts.
export const useBugReports = () =>
  useQuery({ queryKey: queryKeys.bugReports, queryFn: () => bugReportsApi.getAll(), staleTime: 0 });

export const useOpenBugReportCount = (enabled: boolean) =>
  useQuery({ queryKey: queryKeys.bugReportCount, queryFn: () => bugReportsApi.openCount(), enabled, staleTime: 15_000 });
