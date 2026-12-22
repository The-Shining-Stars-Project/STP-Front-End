"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Bug, Check, CheckCircle2, ImageIcon, Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { queryKeys, useBugReports } from "@/lib/api/hooks";
import { bugReportsApi } from "@/lib/api/bugReports";
import { ApiError, describeApiError } from "@/lib/api/client";
import { timestampLabel } from "@/lib/format";
import LoadError from "@/app/components/LoadError";
import EmptyState from "../components/EmptyState";
import { SkeletonList } from "../components/Skeleton";
import type { BugReportDto, UpdateBugReportDto } from "@/lib/types/api";

type Tab = "open" | "fixed" | "all";

const EMPTY: Record<Tab, { title: string; description: string }> = {
  open:  { title: "No open reports", description: "When someone uses Report a problem in the menu, it shows up here." },
  fixed: { title: "Nothing fixed yet", description: "Reports move here when you mark them fixed." },
  all:   { title: "No reports yet", description: "When someone uses Report a problem in the menu, it shows up here." },
};

export default function BugReportsPage() {
  const reportsQ = useBugReports();
  const [tab, setTab] = useState<Tab>("open");

  const all = reportsQ.data ?? [];
  const byTab: Record<Tab, BugReportDto[]> = {
    open: all.filter((r) => !r.fixedAt),
    fixed: all.filter((r) => r.fixedAt),
    all,
  };
  const shown = byTab[tab];

  return (
    <div className="adm-main">
      <div className="adm-topbar">
        <div className="titles">
          <h1>Bug Reports</h1>
          <span className="date">Problems people reported from inside the CRM</span>
        </div>
        <div className="right">
          <button className="ss-btn" type="button" onClick={() => reportsQ.refetch()} disabled={reportsQ.isFetching}>
            <RefreshCw className="ss-btn-icon" />
            {reportsQ.isFetching ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <div className="adm-content">
        <div className="filter-bar">
          {([["open", "Open"], ["fixed", "Fixed"], ["all", "All"]] as const).map(([key, label]) => (
            <button
              key={key} type="button" aria-pressed={tab === key}
              className={`ss-chip${tab === key ? " is-active" : ""}`} style={{ cursor: "pointer" }}
              onClick={() => setTab(key)}
            >
              {label}{reportsQ.data ? ` (${byTab[key].length})` : ""}
            </button>
          ))}
        </div>

        {reportsQ.isError && reportsQ.data && !reportsQ.isFetching && (
          <div role="alert" style={{ padding: "8px 12px", borderRadius: "var(--r-md)", background: "var(--danger-fill)", color: "var(--danger-text)", fontSize: 13 }}>
            Couldn&apos;t refresh, so this list may be out of date. {describeApiError(reportsQ.error, "Check your connection and try again.")}
          </div>
        )}

        {reportsQ.isPending ? (
          <div className="ss-card"><SkeletonList rows={4} /></div>
        ) : reportsQ.isError && !reportsQ.data ? (
          <div className="ss-card">
            <LoadError title="Couldn't load bug reports" error={reportsQ.error} onRetry={() => reportsQ.refetch()} />
          </div>
        ) : shown.length === 0 ? (
          <div className="ss-card"><EmptyState icon={tab === "open" ? CheckCircle2 : Bug} {...EMPTY[tab]} /></div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
            {shown.map((r) => <ReportCard key={r.id} report={r} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0, gridColumn: wide ? "1 / -1" : undefined }}>
      <dt className="ss-label" style={{ marginBottom: 2 }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 13, color: "var(--fg-secondary)", overflowWrap: "anywhere" }}>{children}</dd>
    </div>
  );
}

function ReportCard({ report }: { report: BugReportDto }) {
  const queryClient = useQueryClient();
  // Null until typed in, so a note another admin saves still shows up here.
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<{ url: string } | "loading" | null>(null);

  const note = draft ?? report.adminNote ?? "";
  const noteChanged = note.trim() !== (report.adminNote ?? "");
  const fixed = report.fixedAt !== null;

  const shotUrl = typeof shot === "object" ? shot?.url : undefined;
  useEffect(() => () => { if (shotUrl) URL.revokeObjectURL(shotUrl); }, [shotUrl]);

  async function save(change: UpdateBugReportDto) {
    setBusy(true);
    setError(null);
    try {
      // A half-written note goes along with Mark fixed or Reopen rather than being dropped.
      const saved = await bugReportsApi.update(report.id, noteChanged ? { adminNote: note.trim(), ...change } : change);
      setDraft(null);
      setConfirming(false);
      if (!saved.hasScreenshot) setShot(null);
      queryClient.setQueryData<BugReportDto[]>(queryKeys.bugReports, (old) => old?.map((r) => (r.id === saved.id ? saved : r)));
      queryClient.invalidateQueries({ queryKey: queryKeys.bugReportCount });
    } catch (err) {
      setError(describeApiError(err, "Couldn't save that. Try again."));
      // A 409 means the report changed under us; show what it looks like now.
      if (err instanceof ApiError && err.status === 409) queryClient.invalidateQueries({ queryKey: queryKeys.bugReports });
    } finally {
      setBusy(false);
    }
  }

  async function showScreenshot() {
    setShot("loading");
    setError(null);
    try {
      const { blob } = await bugReportsApi.screenshot(report.id);
      setShot({ url: URL.createObjectURL(blob) });
    } catch (err) {
      setShot(null);
      setError(describeApiError(err, "Couldn't open the screenshot. Try again."));
    }
  }

  return (
    <article className="ss-card" aria-label={`Report from ${report.reporterName}`} style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
      <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 500, fontSize: 14 }}>{report.reporterName}</div>
          <div className="ss-meta">{timestampLabel(report.createdAt)}</div>
        </div>
        {fixed
          ? <span className="ss-badge is-active"><Check />Fixed</span>
          : <span className="ss-badge is-prospective"><AlertCircle />Open</span>}
      </div>

      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: "75ch" }}>{report.description}</p>

      <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "var(--space-3) var(--space-5)" }}>
        <Fact label="Page">
          {report.pagePath ? <Link href={report.pagePath} style={{ color: "var(--primary)" }}>{report.pagePath}</Link> : "Not recorded"}
        </Fact>
        {report.subject && <Fact label="Star, program or week">{report.subject}</Fact>}
        <Fact label="What this login could see">{report.reporterAccess}</Fact>
        <Fact label="Email">{report.reporterEmail}</Fact>
        <Fact label="Screen">{report.screenSize ?? "Not recorded"}</Fact>
        <Fact label="Browser" wide>{report.userAgent ?? "Not recorded"}</Fact>
      </dl>

      <div>
        <div className="ss-label" style={{ marginBottom: 4 }}>Errors just before</div>
        {report.recentErrors.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--fg-secondary)" }}>None</div>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 12, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", color: "var(--fg-secondary)", lineHeight: 1.7, overflowWrap: "anywhere" }}>
            {report.recentErrors.map((e, i) => <li key={i}>{timeOnly(e.at)} {e.what}</li>)}
          </ul>
        )}
      </div>

      {report.hasScreenshot && (
        typeof shot === "object" && shot ? (
          // eslint-disable-next-line @next/next/no-img-element -- a private blob: URL; next/image cannot fetch it
          <img src={shot.url} alt={`Screenshot from ${report.reporterName}`} style={{ maxWidth: "100%", maxHeight: 640, objectFit: "contain", alignSelf: "flex-start", borderRadius: "var(--r-md)", border: "0.5px solid var(--border-hover)" }} />
        ) : (
          <div>
            <button type="button" className="ss-btn" onClick={showScreenshot} disabled={shot === "loading"}>
              <ImageIcon className="ss-btn-icon" />{shot === "loading" ? "Opening…" : "Show screenshot"}
            </button>
          </div>
        )
      )}

      <div>
        <label htmlFor={`note-${report.id}`} className="ss-label" style={{ display: "block", marginBottom: 6 }}>Admin note</label>
        <textarea
          id={`note-${report.id}`} rows={2} maxLength={2000} value={note} disabled={busy}
          placeholder="What you found, what you changed"
          onChange={(e) => setDraft(e.target.value)}
          style={{ width: "100%", padding: "10px 12px", resize: "vertical", lineHeight: 1.5 }}
        />
      </div>

      {error && <div role="alert" style={{ fontSize: 13, color: "var(--danger-text)" }}>{error}</div>}

      <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
        {confirming ? (
          // Its own key, with "Keep open" focused and sitting where "Mark fixed" was: otherwise a
          // double-click or a second Enter lands on Delete before anyone has read the warning.
          <Fragment key="confirm">
            <span role="alert" style={{ marginRight: "auto", fontSize: 13, color: "var(--fg-secondary)" }}>This deletes the screenshot, and reopening won&apos;t bring it back. The rest of the report stays.</span>
            <button type="button" className="ss-btn" onClick={(e) => { if (e.detail < 2) save({ isFixed: true, deleteScreenshot: true }); }} disabled={busy}>
              {busy ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" /> : <Check className="ss-btn-icon" />}
              Delete and mark fixed
            </button>
            <button type="button" className="ss-btn" autoFocus onClick={(e) => { if (e.detail < 2) setConfirming(false); }} disabled={busy}>Keep open</button>
          </Fragment>
        ) : (
          <Fragment key="actions">
            {fixed && (
              <span className="ss-meta" style={{ marginRight: "auto" }}>
                Fixed {timestampLabel(report.fixedAt!)}{report.fixedByName ? ` by ${report.fixedByName}` : ""}
              </span>
            )}
            <button type="button" className="ss-btn" onClick={() => save({})} disabled={busy || !noteChanged}>Save note</button>
            {fixed ? (
              <button type="button" className="ss-btn" onClick={() => save({ isFixed: false })} disabled={busy}>
                <RotateCcw className="ss-btn-icon" />Reopen
              </button>
            ) : (
              <button type="button" className="ss-btn ss-btn-primary" disabled={busy}
                onClick={() => (report.hasScreenshot ? setConfirming(true) : save({ isFixed: true }))}>
                <Check className="ss-btn-icon" />Mark fixed
              </button>
            )}
          </Fragment>
        )}
      </div>
    </article>
  );
}

/** "10:42:13 AM" for the reader; the value came from the reporter's browser, so it may be junk. */
function timeOnly(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US");
}
