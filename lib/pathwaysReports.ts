import { daysUntil, localDateKey, parseLocalDate } from "./format";

export type PathwaysReportDue = {
  /** "6-month report", "12-month report", "18-month report", … */
  label: string;
  /** yyyy-MM-dd */
  due: string;
  daysUntil: number;
};

/**
 * Pathways stars owe a progress report 6 and 12 months after their start date, then
 * every 6 months onward. Returns the next due date: today or later, never in the past.
 */
export function nextPathwaysReportDue(startDate: string, programTrack: string): PathwaysReportDue | null {
  if (programTrack !== "Pathways" || !startDate) return null;
  const start = parseLocalDate(startDate);
  if (Number.isNaN(start.getTime())) return null;

  const today = parseLocalDate(localDateKey()).getTime();
  const due = new Date(start);
  let months = 0;
  do {
    months += 6;
    // Each one counts from the start date. A month without that day (the 31st) uses its last day.
    due.setFullYear(start.getFullYear(), start.getMonth() + months, start.getDate());
    if (due.getDate() !== start.getDate()) due.setDate(0);
  } while (due.getTime() < today);

  const iso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`;
  return {
    label: `${months}-month report`,
    due: iso,
    daysUntil: daysUntil(iso),
  };
}
