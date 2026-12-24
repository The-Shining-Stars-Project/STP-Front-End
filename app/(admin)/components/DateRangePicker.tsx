"use client";

import { useId, useState } from "react";
import { RANGE_LABELS, presetRange, rangeProblem, rangeText, type DateRange, type RangePreset } from "@/lib/dateRange";

const ALL_PRESETS: readonly RangePreset[] = [
  "this-month", "last-month", "this-quarter", "last-6-months", "this-year", "last-year", "all", "custom",
];

/**
 * The dates a report covers. A named choice applies straight away; typed dates apply once both are
 * complete and in order, so a half-typed year never loads anything.
 */
export default function DateRangePicker({
  value,
  onChange,
  presets = ALL_PRESETS,
  label = "Dates",
  disabled = false,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
  presets?: readonly RangePreset[];
  label?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const custom = value.preset === "custom";
  const typed = draft ?? { from: value.from ?? "", to: value.to ?? "" };
  const problem = !custom ? null
    : !typed.from || !typed.to ? "Pick a start and an end date."
    : rangeProblem(typed.from, typed.to);

  function choose(preset: RangePreset) {
    setDraft(null);
    onChange(preset === "custom" ? { ...value, preset } : presetRange(preset));
  }

  function type(next: { from: string; to: string }) {
    setDraft(next);
    if (next.from && next.to && !rangeProblem(next.from, next.to)) onChange({ preset: "custom", ...next });
  }

  return (
    <div className="range-picker">
      <label htmlFor={`${id}-preset`}>{label}</label>
      <select id={`${id}-preset`} value={value.preset} disabled={disabled} onChange={(e) => choose(e.target.value as RangePreset)}>
        {presets.map((p) => <option key={p} value={p}>{RANGE_LABELS[p]}</option>)}
      </select>
      {custom ? (
        <>
          <input type="date" aria-label="From" value={typed.from} disabled={disabled} aria-invalid={problem !== null} aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(e) => type({ ...typed, from: e.target.value })} />
          <span aria-hidden="true">to</span>
          <input type="date" aria-label="To" value={typed.to} disabled={disabled} aria-invalid={problem !== null} aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(e) => type({ ...typed, to: e.target.value })} />
          {problem && <span id={`${id}-problem`} role="status" className="range-problem">{problem} Still showing {rangeText(value.from, value.to)}.</span>}
        </>
      ) : (
        value.preset !== "all" && <span className="range-text">{rangeText(value.from, value.to)}</span>
      )}
    </div>
  );
}
