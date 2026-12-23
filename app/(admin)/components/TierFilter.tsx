"use client";

import type { ProgressLevel } from "@/lib/types/api";

/** A tier, or "NotSet" for stars nobody has picked one for this month. */
export type TierFilterValue = ProgressLevel | "NotSet";

export const TIERS: { value: TierFilterValue; label: string }[] = [
  { value: "Novice", label: "Novice" },
  { value: "Intermediate", label: "Intermediate" },
  { value: "Expert", label: "Expert" },
  { value: "Vocational", label: "Vocational" },
  { value: "NotApplicable", label: "N/A" },
  { value: "NotSet", label: "Not set" },
];

/** The chip a star belongs under. A missing tier is "Not set", never Novice. */
export function tierKey(tier: ProgressLevel | null | undefined): TierFilterValue {
  return tier ?? "NotSet";
}

/** Chip row: "All tiers" or one primary tier (from Per-Star Planning). null = all. */
export default function TierFilter({ value, onChange, counts }: {
  value: TierFilterValue | null;
  onChange: (v: TierFilterValue | null) => void;
  counts?: Map<TierFilterValue, number>;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span className="ss-label" style={{ color: "var(--fg-tertiary)", marginRight: 2 }}>Tier</span>
      <button type="button" className={`ss-chip${value === null ? " is-active" : ""}`} aria-pressed={value === null} style={{ cursor: "pointer" }} onClick={() => onChange(null)}>All tiers</button>
      {/* The chosen chip stays even at 0, or the page is filtered with nothing showing why. */}
      {TIERS.filter((t) => !counts || t.value === value || (counts.get(t.value) ?? 0) > 0).map((t) => (
        <button key={t.value} type="button" className={`ss-chip${value === t.value ? " is-active" : ""}`} aria-pressed={value === t.value} style={{ cursor: "pointer" }} onClick={() => onChange(value === t.value ? null : t.value)}>
          {t.label}{counts && <span style={{ opacity: 0.7, marginLeft: 4 }}>{counts.get(t.value) ?? 0}</span>}
        </button>
      ))}
    </div>
  );
}
