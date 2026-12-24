// One star's report as a list of blocks. The page and the PDF both draw these blocks, so what an
// admin checks on screen is what gets saved. Pure functions: nothing here fetches or draws.

import { attendanceLabel } from "./attendanceStatus";
import { fullDate, rangeText } from "./dateRange";
import { localDateKey, parseLocalDate } from "./format";
import { STAR_STATUS_LABELS } from "./starStatus";
import type { DataScore, GoalBankKind, ProgramTrack, ProgressLevel, StarReportDto, StarReportProgramDto, StarReportSkillDto } from "./types/api";

export type ReportKind = "annual" | "six-month" | "exit" | "custom";

export const KIND_LABELS: Record<ReportKind, string> = {
  annual: "Annual report",
  "six-month": "6-month report",
  exit: "Exit report",
  custom: "Star report",
};

/** What can be left out. Attendance totals and absence dates are always in. */
export type ReportSection =
  | "classes" | "roster" | "events" | "skills" | "goals" | "arts" | "notes" | "ipp" | "dob";

export const SECTIONS: { key: ReportSection; label: string; hint?: string }[] = [
  { key: "classes", label: "Every class date" },
  { key: "roster", label: "Teachers, groups and locations" },
  { key: "events", label: "Productions and events" },
  { key: "skills", label: "Skill levels and weekly scores" },
  { key: "goals", label: "Monthly goals, summaries and weekly notes", hint: "Typed by teachers, can mention health or other stars" },
  { key: "arts", label: "Current level and arts goal", hint: "Can describe support needs" },
  { key: "notes", label: "Class and event notes", hint: "Can mention health or other stars" },
  { key: "ipp", label: "IPP summary", hint: "Can name a diagnosis" },
  { key: "dob", label: "Date of birth" },
];

// A copy may leave the building, so class notes, the IPP summary and the date of birth start off.
export const DEFAULT_SECTIONS: readonly ReportSection[] = ["classes", "roster", "events", "skills", "goals", "arts"];

export type ReportOptions = {
  kind: ReportKind;
  sections: ReadonlySet<ReportSection>;
  madeBy: string;
  /** Exit report only. */
  lastDay?: string | null;
  reason?: string;
};

export type Block =
  | { kind: "section"; text: string; color?: string }
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "facts"; rows: [string, string][] }
  /** `wide` columns share the spare width; the rest are as narrow as their text. */
  | { kind: "table"; head: string[]; rows: string[][]; wide: number[] };

/** Dates, times and marks stay on one line, so long notes beside them can't squeeze them onto two. */
export const staysOnOneLine = (t: Extract<Block, { kind: "table" }>, text: string, column: number) =>
  !t.wide.includes(column) && text.split("\n").every((line) => line.length <= 24);

export type ReportDoc = { title: string; name: string; org: string; period: string; blocks: Block[] };

const ORG = "The Shining Stars Project";
const LEVELS: Record<ProgressLevel, string> = {
  Novice: "Novice", Intermediate: "Intermediate", Expert: "Expert", Vocational: "Vocational", NotApplicable: "NA",
};
const SCORES: Record<DataScore, string> = {
  Refusal: "0", FullPrompts: "1", MinimalPrompts: "2", Independent: "3", NotApplicable: "NA",
};
const NOTE_KINDS: Record<GoalBankKind, string> = {
  Strength: "Strength", AreaForImprovement: "Area for improvement", NewGoal: "New goal",
};
const TRACKS: Record<ProgramTrack, string> = { PartTime: "Part-time", Pathways: "Pathways" };

const monthName = (key: string) =>
  parseLocalDate(`${key}-01`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rate = (present: number, absent: number) =>
  present + absent === 0 ? "—" : `${Math.round((100 * present) / (present + absent))}%`;

/**
 * What the saved document is called. The dates are in it so a report made before its period ended
 * can't be mistaken for, or block, the finished one: only a whole year that is over gets the bare name.
 * Two reports with the same name are the same report.
 */
export function reportName(kind: ReportKind, from: string | null, to: string | null, lastDay?: string | null): string {
  const label = KIND_LABELS[kind];
  if (kind === "exit") return `${label} (${lastDay ? `last day ${fullDate(lastDay)}` : `made ${fullDate(localDateKey())}`})`;
  if (kind === "annual" && from && to && to < localDateKey()
    && from.endsWith("-01-01") && to === `${from.slice(0, 4)}-12-31`) return `${label} ${from.slice(0, 4)}`;
  if (!from && !to) return `${label} (up to ${fullDate(localDateKey())})`;
  return `${label} (${rangeText(from, to)})`;
}

/** A name every computer accepts, with the star in it: a folder of "Annual report 2026.pdf" invites mix-ups. */
export function reportFileName(docName: string, starName: string): string {
  return `${docName} - ${starName}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) + ".pdf";
}

/** Letters, accents and marks the PDF's font (Roboto) can draw. Anything else prints as an empty box. */
const IN_FONT = /[\n\r\t\u0020-\u007E\u00A1-\u017F\u0192\u01A0\u01A1\u01AF\u01B0\u0218-\u021B\u02BC\u02C6\u02C7\u02D8-\u02DD\u0300\u0301\u0303\u0309\u0323\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03CE\u0400-\u0486\u0488-\u0513\u1E80-\u1E85\u1E9E\u1EA0-\u1EF9\u2010\u2011\u2013-\u2015\u2017-\u201E\u2020-\u2022\u2025-\u2027\u2030\u2032\u2033\u2039\u203A\u2044\u2070\u2074-\u208E\u20A6-\u20AC\u2116\u2122\u215B-\u215E\u2202\u2206\u2211\u2212\u221A\u221E\u2248\u2260\u2264\u2265\u25A0\u25CA\u25CB\u25CF]/u;

/**
 * Swaps what the PDF's font can't draw for something it can. The page shows the same text as the PDF,
 * so what is checked is what is saved: a letter from another alphabet shows as "?" in both, where it
 * used to look right on screen and print as an empty box.
 */
export function printable(text: string): string {
  const plain = text.normalize("NFC")
    .replace(/[\u00A0\u202F\u2000-\u200A\u3000]/g, " ").replace(/[\u200B\u200C\u2060\uFEFF\u00AD]/g, "").replace(/[\u2028\u2029]/g, "\n")
    .replace(/[→➔➜➡➤►▶⇒⟶]\uFE0F?/gu, "->").replace(/[←⬅◀⇐⟵]\uFE0F?/gu, "<-").replace(/[↔⇔]\uFE0F?/gu, "<->")
    .replace(/[↑⬆⇑▲]\uFE0F?/gu, "(up)").replace(/[↓⬇⇓▼]\uFE0F?/gu, "(down)")
    .replace(/[✓✔☑✅☒]\uFE0F?/gu, "[x]").replace(/[☐⬜□▢]\uFE0F?/gu, "[ ]").replace(/[✗✘❌✖✕]\uFE0F?/gu, "(no)")
    .replace(/[★☆⭐]\uFE0F?/gu, "*").replace(/[▪◦‣⁃∙⬤◆❖➢\uF0B7\uF0A7\uF0D8]\uFE0F?/gu, "•").replace(/[ʻʽ]/g, "'")
    // Text copied out of a PDF joins letters: "speci\uFB01c".
    .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC")).replace(/\u2012/g, "\u2013")
    .replace(/ ?(?![©®™])[\p{Extended_Pictographic}\p{Regional_Indicator}][\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]*/gu, "")
    .replace(/[\uFE0F\u20E3\u200D]/g, "")
    .replace(/[\s\S]/gu, (c) => (IN_FONT.test(c) ? c : "?"));
  return plain.trim() || !text.trim() ? plain : "(emoji)";
}

const printableBlock = (b: Block): Block => {
  switch (b.kind) {
    case "facts": return { ...b, rows: b.rows.map(([k, v]): [string, string] => [k, printable(v)]) };
    case "table": return { ...b, rows: b.rows.map((r) => r.map(printable)) };
    default: return { ...b, text: printable(b.text) };
  }
};

/** Nothing happened in these dates, so there is no report worth filing. */
export const hasNothing = (r: StarReportDto): boolean =>
  r.programs.every((p) => p.classes.length === 0) && r.events.length === 0 && r.skills.length === 0 && r.months.length === 0;

export function buildReport(r: StarReportDto, o: ReportOptions): ReportDoc {
  const has = (s: ReportSection) => o.sections.has(s);
  const enrolled = r.programs.filter((p) => p.enrolledNow);
  const title = reportName(o.kind, r.from, r.to, o.lastDay);
  const period = rangeText(r.from, r.to);

  const facts: [string, string][] = [["Name", r.name]];
  if (r.preferredName && r.preferredName !== r.name) facts.push(["Preferred name", r.preferredName]);
  if (has("dob")) facts.push(["Date of birth", r.dateOfBirth ? fullDate(r.dateOfBirth) : "Not recorded"]);
  facts.push(
    ["Started", fullDate(r.startDate)],
    [enrolled.length === 1 ? "Program" : "Programs", enrolled.map((p) => p.programName).join(" and ") || "None now"],
    ["Status", `${STAR_STATUS_LABELS[r.status]} on ${fullDate(r.madeOn)}`],
  );
  if (o.kind === "exit") {
    facts.push(["Last day", o.lastDay ? fullDate(o.lastDay) : "Not recorded"]);
    if (o.reason?.trim()) facts.push(["Reason for leaving", o.reason.trim()]);
  }
  facts.push(["Dates covered", period[0].toUpperCase() + period.slice(1)], ["Made", `${fullDate(r.madeOn)} by ${o.madeBy}`]);

  const blocks: Block[] = [{ kind: "facts", rows: facts }];
  for (const p of r.programs) blocks.push(...programBlocks(r, p, has));

  if (has("events")) {
    blocks.push({ kind: "section", text: "Productions and events" });
    if (r.events.length === 0) blocks.push({ kind: "text", text: "None in these dates.", muted: true });
    else blocks.push(
      { kind: "text", text: "Kept apart from class attendance and not part of any rate above.", muted: true },
      {
        kind: "table", wide: has("notes") ? [1, 4] : [1],
        head: ["Date", "Event", "Type", "Mark", ...(has("notes") ? ["Notes"] : [])],
        rows: r.events.map((e) => [
          fullDate(e.date), [e.title, has("roster") && (e.location ?? e.venue)].filter(Boolean).join(", "), e.category, attendanceLabel(e.status),
          ...(has("notes") ? [e.notes.join("\n")] : []),
        ]),
      },
    );
  }

  if (has("skills")) blocks.push(...skillBlocks(r, enrolled));
  if (has("goals")) blocks.push(...monthBlocks(r, enrolled.length > 1, has("skills")));

  if (has("arts") || has("ipp")) {
    const profile: [string, string | null][] = [
      ...(has("arts") ? [["Current level", r.currentLevel], ["Arts goal", r.artsGoal]] as [string, string | null][] : []),
      ...(has("ipp") ? [["IPP summary", r.ippSummary]] as [string, string | null][] : []),
    ];
    blocks.push({ kind: "section", text: `Arts profile on ${fullDate(r.madeOn)}` });
    blocks.push({ kind: "facts", rows: profile.map(([k, v]) => [k, v?.trim() || "Not recorded"]) });
  }

  const out = SECTIONS.filter((s) => !has(s.key)).map((s) => s.label.toLowerCase().replace("ipp", "IPP"));
  blocks.push({ kind: "section", text: "About this report" });
  blocks.push({ kind: "text", text: "Attendance rate is classes present divided by classes present or absent. Rescheduled, not scheduled and not marked classes are left out of it." });
  const monthly = [has("skills") && "skill levels and scores", has("goals") && "goals, summaries and weekly notes"].filter(Boolean).join(", ");
  if (monthly) blocks.push({ kind: "text", text: `${monthly[0].toUpperCase()}${monthly.slice(1)} cover whole months.` });
  if (has("classes")) blocks.push({ kind: "text", text: "A class where nobody was marked present or absent is not listed." });
  if (has("classes") && r.programs.some((p) => p.notScheduled > 0)) {
    blocks.push({ kind: "text", text: `Not scheduled classes, such as days the star doesn't come, are in the totals but not in the list of classes${has("notes") ? ", unless they have a note" : ""}.` });
  }
  if (has("roster")) blocks.push({ kind: "text", text: "Locations come from the Roster for that quarter, or the last quarter that named one." });
  blocks.push({ kind: "text", text: `Not in this report: ${[...out, "the allergies and medical fields on the profile", "contacts and guardians", "billing"].join(", ")}.` });

  return { title, name: printable(r.name), org: ORG, period, blocks: blocks.map(printableBlock) };
}

function programBlocks(r: StarReportDto, p: StarReportProgramDto, has: (s: ReportSection) => boolean): Block[] {
  const blocks: Block[] = [{ kind: "section", text: p.enrolledNow ? p.programName : `${p.programName} (not enrolled now)`, color: p.programColorHex }];

  // The CRM started in September 2026: without this line a 2026 report reads as a full year.
  if (p.firstClassOn && (!r.from || p.firstClassOn > r.from) && r.startDate < p.firstClassOn) {
    blocks.push({ kind: "text", text: `Attendance in the CRM begins ${fullDate(p.firstClassOn)} for this program. Earlier classes are not in this report.` });
  }
  if (p.classes.length === 0 && p.notScheduled === 0) {
    blocks.push({ kind: "text", text: "No classes marked in these dates.", muted: true });
  } else {
    const rows: [string, string][] = [
      ["Attendance rate", `${rate(p.present, p.absent)} (${p.present} present, ${p.absent} absent)`],
    ];
    if (p.rescheduled) rows.push(["Rescheduled", String(p.rescheduled)]);
    if (p.notScheduled) rows.push(["Not scheduled", String(p.notScheduled)]);
    if (p.unmarked) rows.push(["Not marked", plural(p.unmarked, "class", "classes")]);
    rows.push(["Hours present", p.present === 0 ? "0" : p.hoursPresent === null
      ? "Not recorded"
      : `${p.hoursPresent} ${p.presentWithoutHours > 0 ? `recorded for ${p.present - p.presentWithoutHours} of ${plural(p.present, "class", "classes")} present` : `over ${plural(p.present, "class", "classes")}`}`]);
    const absences = p.classes.filter((c) => c.status === "Absent").map((c) => fullDate(c.date));
    if (absences.length) rows.push(["Absent on", absences.join("; ")]);
    blocks.push({ kind: "facts", rows });

    // The API sends a Not scheduled day only when it has a note, so counting them by month would be wrong.
    const expected = p.classes.filter((c) => c.status !== "NotScheduled");
    const months = [...new Set(expected.map((c) => c.date.slice(0, 7)))];
    if (months.length > 1) {
      blocks.push({ kind: "heading", text: "By month" });
      blocks.push({
        kind: "table", wide: [0, 1, 2, 3, 4], head: ["Month", "Present", "Absent", "Rate", "Rescheduled or not marked"],
        rows: months.map((m) => {
          const mine = expected.filter((c) => c.date.startsWith(m));
          const present = mine.filter((c) => c.status === "Present").length;
          const absent = mine.filter((c) => c.status === "Absent").length;
          return [monthName(m), String(present), String(absent), rate(present, absent), String(mine.length - present - absent)];
        }),
      });
    }
  }

  if (has("roster") && p.placements.length) {
    blocks.push({ kind: "heading", text: "Teacher, group and location" });
    blocks.push({
      kind: "table", wide: [1, 2, 3], head: ["Quarter", "Teacher", "Group", "Location"],
      rows: p.placements.map((q) => [
        q.fromTerm ? `${q.term} (from ${q.fromTerm})` : q.term, q.teacher ?? "Unassigned", q.group ?? "—", q.location,
      ]),
    });
  }

  const listed = p.classes.filter((c) => c.status !== "NotScheduled" || has("notes"));
  if (has("classes") && listed.length) {
    // Hours and times are only typed for some programs: an empty column reads as missing data.
    const hours = listed.some((c) => c.hours !== null);
    const times = listed.some((c) => c.timeRange);
    blocks.push({ kind: "heading", text: "Every class" });
    // Left out with the rest of the locations, or a copy would show what "Not in this report" says it doesn't.
    const rooms = has("roster");
    const head = ["Date", ...(times ? ["Time"] : []), ...(hours ? ["Class hours"] : []), ...(rooms ? ["Location"] : []), "Mark", ...(has("notes") ? ["Notes"] : [])];
    blocks.push({
      kind: "table", head, wide: [head.indexOf(rooms ? "Location" : "Mark"), ...(has("notes") ? [head.length - 1] : [])],
      rows: listed.map((c) => [
        fullDate(c.date), ...(times ? [c.timeRange ?? "—"] : []), ...(hours ? [c.hours === null ? "—" : String(c.hours)] : []),
        ...(rooms ? [c.location] : []), c.status === "Unmarked" ? "Not marked" : attendanceLabel(c.status), ...(has("notes") ? [c.notes.join("\n")] : []),
      ]),
    });
  }
  return blocks;
}

const MONTHS_PER_TABLE = 6;

function skillBlocks(r: StarReportDto, enrolled: StarReportProgramDto[]): Block[] {
  const blocks: Block[] = [{ kind: "section", text: "Skills" }];
  if (r.skills.length === 0) return [...blocks, { kind: "text", text: "No weekly scores or confirmed levels in these dates.", muted: true }];

  blocks.push({ kind: "text", text: "Each month shows the level, then the weekly scores: 0 refusal, 1 full prompts, 2 minimal prompts, 3 independent, NA not applicable. A level with * was confirmed by a teacher; the others are worked out from the scores." });
  if (enrolled.length > 1) blocks.push({ kind: "text", text: "Scores belong to a skill set (Part-time or Pathways). Two programs that use the same skill set share one set of scores.", muted: true });

  for (const track of ["PartTime", "Pathways"] as const) {
    const skills = r.skills.filter((s) => s.track === track);
    if (skills.length === 0) continue;
    const months = [...new Set(skills.flatMap((s) => s.months.map((m) => m.monthKey)))].sort();
    for (let i = 0; i < months.length; i += MONTHS_PER_TABLE) {
      const cols = months.slice(i, i + MONTHS_PER_TABLE);
      for (const area of [...new Set(skills.map((s) => s.areaName))]) {
        const rows = skills.filter((s) => s.areaName === area && s.months.some((m) => cols.includes(m.monthKey)));
        if (rows.length === 0) continue;
        blocks.push({ kind: "heading", text: `${TRACKS[track]}: ${area}` });
        blocks.push({ kind: "table", wide: [0], head: ["Skill", ...cols.map(monthName)], rows: rows.map((s) => [s.skillName, ...cols.map((m) => levelCell(s, m))]) });
      }
    }
  }
  return blocks;
}

function levelCell(skill: StarReportSkillDto, monthKey: string): string {
  const m = skill.months.find((x) => x.monthKey === monthKey);
  if (!m) return "—";
  const level = LEVELS[m.level] + (m.confirmed ? "*" : "");
  return m.scores.length ? `${level}\n${m.scores.map((s) => SCORES[s.score]).join(", ")}` : level;
}

function monthBlocks(r: StarReportDto, twoPrograms: boolean, levels: boolean): Block[] {
  const blocks: Block[] = [];
  for (const m of r.months) {
    const rows: [string, string][] = [];
    const add = (label: string, text: string | null) => { if (text?.trim()) rows.push([label, text.trim()]); };
    if (levels) add("Level for the month", m.level && LEVELS[m.level]);
    add("Monthly goal", m.monthlyGoal);
    add("How we support", m.howIllSupport);
    add("Summary", m.progressNarrative);
    add("For next month", m.nextMonthUpdate);
    for (const n of m.notes) rows.push([`Week ${n.weekNumber}`, `${NOTE_KINDS[n.kind]}: ${n.text}`]);
    if (rows.length) blocks.push({ kind: "heading", text: monthName(m.monthKey) }, { kind: "facts", rows });
  }
  // A month can hold only a level that was left out, so this asks what is left to show, not how many months.
  const note = blocks.length === 0 ? "None in these dates."
    : twoPrograms ? "For the star as a whole: the CRM keeps one set, not one per program." : null;
  return [
    { kind: "section", text: "Goals, summaries and weekly notes" },
    ...(note ? [{ kind: "text", text: note, muted: true } as Block] : []),
    ...blocks,
  ];
}
