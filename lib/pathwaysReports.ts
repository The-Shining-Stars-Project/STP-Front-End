import { daysUntil, localDateKey, parseLocalDate } from "./format";

export type PathwaysReportDue = {
  /** "6-month report", "12-month report", "18-month report", … */
  label: string;
  /** yyyy-MM-dd */
  due: string;
  daysUntil: number;
};

/** Counts from the start date every time. A month without that day (the 31st) uses its last day. */
function monthsAfter(start: Date, months: number): Date {
  const d = new Date(start);
  d.setFullYear(start.getFullYear(), start.getMonth() + months, start.getDate());
  if (d.getDate() !== start.getDate()) d.setDate(0);
  return d;
}

/** Months from the start date to the next report: today or later, never in the past. */
function nextDueMonths(start: Date): number {
  const today = parseLocalDate(localDateKey()).getTime();
  let months = 6;
  while (monthsAfter(start, months).getTime() < today) months += 6;
  return months;
}

function startOf(startDate: string, programTrack: string): Date | null {
  if (programTrack !== "Pathways" || !startDate) return null;
  const start = parseLocalDate(startDate);
  return Number.isNaN(start.getTime()) ? null : start;
}

/**
 * Pathways stars owe a progress report 6 and 12 months after their start date, then
 * every 6 months onward. Returns the next due date: today or later, never in the past.
 */
export function nextPathwaysReportDue(startDate: string, programTrack: string): PathwaysReportDue | null {
  const start = startOf(startDate, programTrack);
  if (!start) return null;
  const months = nextDueMonths(start);
  const due = localDateKey(monthsAfter(start, months));
  return { label: `${months}-month report`, due, daysUntil: daysUntil(due) };
}

/**
 * The six months a report written today is about: the ones that are ending, or the ones that just
 * ended when the next report is still over three months away. Never runs past today.
 */
export function pathwaysReportPeriod(startDate: string, programTrack: string): { from: string; to: string } | null {
  const start = startOf(startDate, programTrack);
  if (!start || startDate.slice(0, 10) > localDateKey()) return null;
  const next = nextDueMonths(start);
  const end = next > 6 && daysUntil(localDateKey(monthsAfter(start, next))) > 92 ? next - 6 : next;
  const last = monthsAfter(start, end);
  last.setDate(last.getDate() - 1);
  const to = localDateKey(last);
  return { from: localDateKey(monthsAfter(start, end - 6)), to: to < localDateKey() ? to : localDateKey() };
}
