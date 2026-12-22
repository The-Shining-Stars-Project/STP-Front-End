// Shared rules and helpers for attachments (star paperwork, staff onboarding files).
// The backend is the authority — it checks the file header too — these mirror its cheap
// rules so the two common mistakes, wrong file and huge file, get an answer before any
// bytes move.

/** The one upload limit in the CRM. Mirrors FileValidation.DefaultMaxBytes in the API. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "10 MB";

/** What the file input offers: PDF plus the two image formats scanners and phones produce. */
export const DOCUMENT_ACCEPT = "application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg";

/** Screenshots on a problem report. */
export const IMAGE_ACCEPT = "image/png,image/jpeg,.png,.jpg,.jpeg";

/** 1234567 → "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Why a chosen file cannot be attached, or null when it can. */
export function documentProblem(file: File): string | null {
  if (!/\.(pdf|png|jpe?g)$/i.test(file.name)) return "Only PDF, PNG or JPG files can be attached.";
  return sizeProblem(file);
}

/** The same check for a screenshot. */
export function imageProblem(file: File): string | null {
  if (!/\.(png|jpe?g)$/i.test(file.name)) return "Only PNG or JPG pictures can be attached.";
  return sizeProblem(file);
}

/** Why a file of any kind is the wrong size, or null when it is fine. */
export function sizeProblem(file: File): string | null {
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return `That file is ${formatBytes(file.size)}; the limit is ${MAX_UPLOAD_LABEL}.`;
  return null;
}

/**
 * Hands a fetched file to the browser as a download. Going through fetch (rather than
 * pointing a link at the URL) keeps the silent session refresh — a plain navigation to an
 * expired-cookie endpoint would land on a raw 401.
 */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
