// The last few things that went wrong in this tab, so a problem report can carry them.
//
// Staff describe a refused save as "the button does nothing"; the 403 behind it is what an
// admin needs. Memory only, never localStorage: classrooms share an iPad, and one person's
// history must not outlive their session (AuthProvider clears this at every sign-in and out).

import type { BugReportErrorDto } from "./types/api";

const MAX_KEPT = 10;

let recent: BugReportErrorDto[] = [];

/**
 * Leave query strings out: a search can hold a star's name. Any that slip through are cut here
 * too, because an API error that crashes a page carries its full URL in the message.
 */
export function recordFailure(what: string): void {
  const safe = what.replace(/\?\S*/g, "");
  recent = [...recent, { at: new Date().toISOString(), what: safe }].slice(-MAX_KEPT);
}

/** Oldest first. */
export function recentFailures(): BugReportErrorDto[] {
  return recent;
}

export function clearRecentFailures(): void {
  recent = [];
}
