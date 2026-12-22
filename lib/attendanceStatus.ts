import type { AttendanceStatus } from "./types/api";

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  Present: "Present",
  Absent: "Absent",
  Unmarked: "Unmarked",
  Rescheduled: "Rescheduled",
  NotScheduled: "Not scheduled",
};

export function attendanceLabel(s: AttendanceStatus): string { return ATTENDANCE_LABELS[s] ?? s; }

/**
 * The marks only coordinators and admins get a button for. Teachers see one of these as a read-only
 * chip. The API also refuses teachers a change back to Unmarked; that is ClearMarkButton's job, so
 * don't add Unmarked here, or every unmarked star gets the chip.
 */
export const MANAGEMENT_ONLY_STATUSES: readonly AttendanceStatus[] = ["Rescheduled", "NotScheduled"];
export function isManagementStatus(s: AttendanceStatus): boolean { return MANAGEMENT_ONLY_STATUSES.includes(s); }
