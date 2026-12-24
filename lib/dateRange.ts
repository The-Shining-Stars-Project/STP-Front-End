// The dates a report covers: a named choice ("Last year") plus the two ends it works out to.
// Both ends are yyyy-MM-dd and included. Null means no limit on that side, as in the API.

import { localDateKey, parseLocalDate } from "./format";

export type RangePreset =
  | "this-month" | "last-month" | "this-quarter" | "last-6-months" | "this-year" | "last-year" | "all" | "custom";

export type DateRange = { preset: RangePreset; from: string | null; to: string | null };

export const RANGE_LABELS: Record<RangePreset, string> = {
  "this-month": "This month",
  "last-month": "Last month",
  "this-quarter": "This quarter",
  "last-6-months": "Last 6 months",
  "this-year": "This year",
  "last-year": "Last year",
  all: "Since the beginning",
  custom: "Choose dates…",
};

/** What a preset means today. A period that is still running ends today, so its label never claims more. */
export function presetRange(preset: Exclude<RangePreset, "custom">, now = new Date()): DateRange {
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = (yy: number, mm: number, dd: number) => localDateKey(new Date(yy, mm, dd));
  const today = localDateKey(now);
  switch (preset) {
    case "this-month": return { preset, from: day(y, m, 1), to: today };
    case "last-month": return { preset, from: day(y, m - 1, 1), to: day(y, m, 0) };
    case "this-quarter": return { preset, from: day(y, m - (m % 3), 1), to: today };
    // The day after the same date six months back; the last day of that month when it is shorter.
    case "last-6-months": {
      const back = Math.min(now.getDate(), new Date(y, m - 5, 0).getDate());
      return { preset, from: day(y, m - 6, back + 1), to: today };
    }
    case "this-year": return { preset, from: day(y, 0, 1), to: today };
    case "last-year": return { preset, from: day(y - 1, 0, 1), to: day(y - 1, 11, 31) };
    case "all": return { preset, from: null, to: null };
  }
}

/** Why the API would refuse these dates, or null. */
export function rangeProblem(from: string | null, to: string | null): string | null {
  const bad = (d: string | null) => d !== null && !/^(20\d\d|2100)-/.test(d);
  if (bad(from) || bad(to)) return "Use a year from 2000 to 2100.";
  if (from && to && from > to) return "The start date is after the end date.";
  return null;
}

const monthDay = (iso: string) => parseLocalDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const fullDate = (iso: string) =>
  parseLocalDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "Jan 1 to Dec 23, 2026", "Jul 1, 2026 to Jun 30, 2027", "since the beginning". Reads on after "for". */
export function rangeText(from: string | null, to: string | null): string {
  if (from && to) {
    if (from === to) return fullDate(from);
    return from.slice(0, 4) === to.slice(0, 4) ? `${monthDay(from)} to ${fullDate(to)}` : `${fullDate(from)} to ${fullDate(to)}`;
  }
  if (from) return `${fullDate(from)} onward`;
  if (to) return `everything up to ${fullDate(to)}`;
  return "since the beginning";
}

/** For file names: "2026-01-01-to-2026-12-23", "all-dates". */
export function rangeSlug(from: string | null, to: string | null): string {
  if (!from && !to) return "all-dates";
  return [from ?? "start", "to", to ?? "now"].join("-");
}

/** "?from=…&to=…" for the API, or "" with no limits. */
export function rangeQuery(from: string | null, to: string | null): string {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const s = q.toString();
  return s ? `?${s}` : "";
}
