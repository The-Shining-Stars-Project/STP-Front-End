/**
 * Weekday sets as the API writes them: "Monday, Wednesday", or "None". A program's `meetingDays` and a
 * star's `programDays` both use it. For a star, "None" means every class day.
 */
export const CLASS_DAYS: { full: string; abbr: string }[] = [
  { full: "Sunday", abbr: "Sun" },
  { full: "Monday", abbr: "Mon" },
  { full: "Tuesday", abbr: "Tue" },
  { full: "Wednesday", abbr: "Wed" },
  { full: "Thursday", abbr: "Thu" },
  { full: "Friday", abbr: "Fri" },
  { full: "Saturday", abbr: "Sat" },
];

/** "Monday, Wednesday" → ["Monday", "Wednesday"]; "None" or nothing → []. */
export function parseDays(s: string | null | undefined): string[] {
  if (!s || s === "None") return [];
  return s.split(",").map((x) => x.trim()).filter(Boolean);
}

const inWeekOrder = (days: string[]) => CLASS_DAYS.filter((d) => days.includes(d.full));

/** ["Wednesday", "Monday"] → "Mon / Wed", for showing. */
export const daysLabel = (days: string[]): string => inWeekOrder(days).map((d) => d.abbr).join(" / ");

/** ["Wednesday", "Monday"] → "Monday, Wednesday", for sending. None picked → "None". */
export const daysToApi = (days: string[]): string => inWeekOrder(days).map((d) => d.full).join(", ") || "None";
