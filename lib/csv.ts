import { saveBlob } from "./files";

type Cell = string | number | null | undefined;

/**
 * One CSV cell. Text that starts with = + - or @ gets an apostrophe, because Excel runs it as a
 * formula: a class note like "- left early" opened as an error. Numbers are left alone.
 */
function cell(v: Cell): string {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = typeof v === "string" && /^\s*[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The mark at the start tells Excel the file is UTF-8. Without it "José" opens as "JosÃ©". */
export function toCsv(rows: Cell[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function saveCsv(rows: Cell[][], fileName: string): void {
  saveBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8;" }), fileName);
}
