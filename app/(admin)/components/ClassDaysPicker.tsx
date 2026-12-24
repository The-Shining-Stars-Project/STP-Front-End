"use client";

import { useRef } from "react";
import { Check } from "lucide-react";
import { CLASS_DAYS, parseDays } from "@/lib/classDays";
import type { ProgramSummaryDto } from "@/lib/types/api";

/**
 * Which of a program's class days a star comes to. `value` holds the days, and an empty list means
 * every class day, which is also what picking all of them comes to: the API stores it that way.
 * Null means nothing is picked, and un-picking the last day goes back to it: that must not turn into
 * "Every class day" when several stars are being set at once.
 */
export default function ClassDaysPicker({ program, value, onChange }: {
  program: ProgramSummaryDto;
  value: string[] | null;
  onChange: (days: string[] | null) => void;
}) {
  const lastTap = useRef({ day: "", at: -Infinity });
  const meets = parseDays(program.meetingDays);
  if (meets.length === 0) {
    return <span style={{ fontSize: 13, color: "var(--fg-secondary)" }}>Set the days {program.name} meets first, on the Programs page.</span>;
  }

  function toggle(day: string, tap: { timeStamp: number }) {
    // An iPad double-tap is one tap. Tapping the last missing day twice went to "Every class day" and
    // then to that day alone.
    const again = lastTap.current.day === day && tap.timeStamp - lastTap.current.at < 500;
    lastTap.current = { day, at: tap.timeStamp };
    if (again) return;
    const now = value ?? [];
    const next = now.includes(day) ? now.filter((d) => d !== day) : [...now, day];
    onChange(next.length === 0 ? null : meets.every((d) => next.includes(d)) ? [] : next);
  }

  return (
    <span role="group" aria-label={`Class days for ${program.name}`} style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      <DayChip label="Every class day" name={`${program.name}: every class day`} on={value?.length === 0} onTap={() => onChange([])} />
      {CLASS_DAYS.filter((d) => meets.includes(d.full)).map((d) => (
        <DayChip key={d.full} label={d.abbr} name={`${program.name}: ${d.full}`} on={value?.includes(d.full) ?? false} onTap={(tap) => toggle(d.full, tap)} />
      ))}
    </span>
  );
}

function DayChip({ label, name, on, onTap }: { label: string; name: string; on: boolean; onTap: (tap: { timeStamp: number }) => void }) {
  return (
    <button type="button" className={`ss-chip${on ? " is-active" : ""}`} aria-pressed={on} aria-label={name} style={{ cursor: "pointer", minHeight: 34 }} onClick={onTap}>
      {label}{on && <Check aria-hidden="true" style={{ width: 12, height: 12 }} />}
    </button>
  );
}
