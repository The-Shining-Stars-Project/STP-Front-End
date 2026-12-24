"use client";

import { useState } from "react";
import { programTint } from "@/lib/programColor";
import { auditApi } from "@/lib/api/audit";
import { saveCsv } from "@/lib/csv";
import type { AuditExportKind } from "@/lib/types/api";

export function EmptyRow({ children }: { children: React.ReactNode }) {
  return <div className="rpt-empty">{children}</div>;
}

export function ProgramName({ name, colorHex }: { name: string; colorHex: string }) {
  return (
    <span className="rpt-program">
      <span className="ss-dot" style={{ background: programTint(colorHex).accent }} aria-hidden="true" />
      {name}
    </span>
  );
}

/** A rate with its bar. No classes marked is a dash: 0% would say they missed everything. */
export function RateBar({ present, absent, pct, colorHex }: { present: number; absent: number; pct: number; colorHex: string }) {
  if (present + absent === 0) return <span className="ss-meta" title="Nothing marked present or absent">—</span>;
  return (
    <span className="rpt-rate">
      <span className="ss-progress" aria-hidden="true">
        <span className="ss-progress-fill" style={{ width: `${pct}%`, background: programTint(colorHex).accent }} />
      </span>
      <span className="pct">{pct}%</span>
    </span>
  );
}

export type SaveExport = (
  kind: AuditExportKind,
  rows: (string | number | null)[][],
  dataRows: number,
  fileName: string,
  scope: string,
) => Promise<void>;

/**
 * Saves a CSV built in the browser, then tells the API what left the building: the server never
 * sees the file, so this is the only record of which export ran and how much was in it.
 *
 * Saved first, recorded after. Refusing the download when the record fails would protect nothing:
 * the rows are already on the page, and the request that loaded them was logged. But a failed
 * record must not vanish, or "never happened" and "happened but wasn't recorded" look the same, so
 * it raises a banner. `scope` is read by more people than the reports are: never put a star's name
 * or what was typed in a search box in it.
 */
export function useExports() {
  const [warning, setWarning] = useState<string | null>(null);

  async function record(exportKind: AuditExportKind, rowCount: number, fileName: string, scope: string) {
    try {
      await auditApi.recordExport({ exportKind, rowCount, fileName, scope });
      setWarning(null);
    } catch {
      setWarning(`“${fileName}” downloaded, but it could not be recorded in the audit log. Loading the data was still logged.`);
    }
  }

  const save: SaveExport = async (kind, rows, dataRows, fileName, scope) => {
    saveCsv(rows, fileName);
    await record(kind, dataRows, fileName, scope);
  };

  return { save, record, warning, dismiss: () => setWarning(null) };
}
