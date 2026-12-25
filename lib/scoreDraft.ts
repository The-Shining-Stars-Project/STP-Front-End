import type { DataScore } from "@/lib/types/api";

/** Scores picked but not stored yet; null clears one. */
export type ScoreDraft = Map<string, DataScore | null>;

/**
 * The draft after a score is picked. Picking the stored score again means nothing to save, except for a
 * score in the save that is running (`sending`): what is stored is about to change, so the pick has to stay.
 */
export function withPick(draft: ScoreDraft, key: string, score: DataScore | null, stored: DataScore | null, sending: ScoreDraft | null): ScoreDraft {
  const next = new Map(draft);
  if (score === stored && !sending?.has(key)) next.delete(key); else next.set(key, score);
  return next;
}

/** What is left to save once `sent` is stored: anything picked while it was saving. */
export function withoutSent(draft: ScoreDraft, sent: ScoreDraft): ScoreDraft {
  return new Map([...draft].filter(([key, score]) => !sent.has(key) || sent.get(key) !== score));
}
