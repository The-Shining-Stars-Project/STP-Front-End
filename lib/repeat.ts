import { parseLocalDate } from "./format";
import type { RepeatFrequency, RepeatMonthlyOn } from "./types/api";

/**
 * Repeat (Oct 2026) — the form shape shared by the event and task modals, and the plain-English
 * summary shown under the picker and on repeating items. The API stores the rule and expands
 * occurrences itself; nothing here computes dates beyond the summary text.
 */
export type RepeatForm = {
  frequency: RepeatFrequency;
  interval: number;
  /** 0 = Sunday … 6 = Saturday (Weekly only). */
  weekdays: number[];
  /** Monthly only. Read it through `fitMonthlyOn`: the date may have moved since it was picked. */
  monthlyOn: RepeatMonthlyOn;
  /** yyyy-MM-dd, or "" for no end. */
  until: string;
};

export const NO_REPEAT: RepeatForm = { frequency: "None", interval: 1, weekdays: [], monthlyOn: "DayOfMonth", until: "" };

export const WEEKDAYS = [
  { n: 0, short: "S", abbr: "Sun", name: "Sunday" },
  { n: 1, short: "M", abbr: "Mon", name: "Monday" },
  { n: 2, short: "T", abbr: "Tue", name: "Tuesday" },
  { n: 3, short: "W", abbr: "Wed", name: "Wednesday" },
  { n: 4, short: "T", abbr: "Thu", name: "Thursday" },
  { n: 5, short: "F", abbr: "Fri", name: "Friday" },
  { n: 6, short: "S", abbr: "Sat", name: "Saturday" },
];

const UNIT: Record<Exclude<RepeatFrequency, "None">, [string, string]> = {
  Daily: ["day", "days"],
  Weekly: ["week", "weeks"],
  Monthly: ["month", "months"],
  Yearly: ["year", "years"],
};

/** The pieces of a DTO that describe its repeat, as a form value. */
export function repeatFromDto(d: { repeatFrequency?: RepeatFrequency; repeatInterval?: number; repeatWeekdays?: number[]; repeatMonthlyOn?: RepeatMonthlyOn; repeatUntil?: string | null }): RepeatForm {
  return {
    frequency: d.repeatFrequency ?? "None",
    interval: Math.max(1, d.repeatInterval ?? 1),
    weekdays: [...(d.repeatWeekdays ?? [])].sort(),
    monthlyOn: d.repeatMonthlyOn ?? "DayOfMonth",
    until: d.repeatUntil ?? "",
  };
}

// ── Monthly on a weekday (Jan 2027): "the 3rd Sunday", "the last Friday" ─────────

const isLastOfItsWeekday = (d: Date) => d.getDate() + 7 > new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

/**
 * The ways a series starting on this date can repeat monthly. A 5th Sunday is only ever "the last":
 * most months have no 5th. The API refuses anything else (RecurrenceRule.CheckMonthlyOn).
 */
export function monthlyChoices(startIso: string): RepeatMonthlyOn[] {
  const d = parseLocalDate(startIso);
  return ["DayOfMonth", ...(d.getDate() <= 28 ? ["NthWeekday" as const] : []), ...(isLastOfItsWeekday(d) ? ["LastWeekday" as const] : [])];
}

/** The picked choice, or the nearest one the date allows when the date has moved since. */
export function fitMonthlyOn(on: RepeatMonthlyOn, startIso?: string | null): RepeatMonthlyOn {
  if (!startIso || monthlyChoices(startIso).includes(on)) return on;
  return on === "LastWeekday" ? "NthWeekday" : "LastWeekday";
}

/** "the 17th", "the 3rd Sunday" or "the last Sunday". */
export function monthlyPhrase(on: RepeatMonthlyOn, startIso: string): string {
  const d = parseLocalDate(startIso);
  if (on === "DayOfMonth") return `the ${ordinal(d.getDate())}`;
  const { name } = WEEKDAYS[d.getDay()];
  return on === "LastWeekday" ? `the last ${name}` : `the ${ordinal(Math.ceil(d.getDate() / 7))} ${name}`;
}

/** The request fields for a repeat form value. `startIso` is the date it will be saved with. */
export function repeatToDto(r: RepeatForm, startIso: string) {
  if (r.frequency === "None") return { repeatFrequency: "None" as RepeatFrequency };
  return {
    repeatFrequency: r.frequency,
    repeatInterval: r.interval,
    repeatWeekdays: r.frequency === "Weekly" ? r.weekdays : [],
    repeatMonthlyOn: r.frequency === "Monthly" ? fitMonthlyOn(r.monthlyOn, startIso) : undefined,
    repeatUntil: r.until || undefined,
  };
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

/**
 * "Every 2 weeks on Mon, Wed until Dec 18, 2026". `startIso` is the first occurrence
 * (an event's date, a task's due date); without it the weekday/day parts are left out.
 */
export function repeatSummary(r: RepeatForm, startIso?: string | null): string {
  if (r.frequency === "None") return "Does not repeat";
  const [one, many] = UNIT[r.frequency];
  let s = r.interval === 1 ? `Every ${one}` : `Every ${r.interval} ${many}`;
  const start = startIso ? parseLocalDate(startIso) : null;

  if (r.frequency === "Weekly") {
    const days = r.weekdays.length > 0 ? r.weekdays : start ? [start.getDay()] : [];
    if (days.length > 0) s += ` on ${[...days].sort().map((d) => WEEKDAYS[d].abbr).join(", ")}`;
  } else if (r.frequency === "Monthly" && start) {
    const on = fitMonthlyOn(r.monthlyOn, startIso);
    s += ` on ${monthlyPhrase(on, startIso!)}`;
    if (on === "DayOfMonth" && start.getDate() > 28) s += " (the last day in shorter months)";
  } else if (r.frequency === "Yearly" && start) {
    s += ` on ${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  }

  if (r.until) s += ` until ${parseLocalDate(r.until).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  return s;
}

/** Problems that would make the API refuse the rule, phrased for the form; null when fine. */
export function repeatProblem(r: RepeatForm, startIso?: string | null): string | null {
  if (r.frequency === "None") return null;
  if (!Number.isInteger(r.interval) || r.interval < 1 || r.interval > 99) return "Repeat every 1–99.";
  if (r.until && startIso && r.until < startIso) return "The repeat can't end before it starts.";
  return null;
}
