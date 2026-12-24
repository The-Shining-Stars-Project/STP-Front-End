"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, FolderDown, Loader2, Users } from "lucide-react";
import Widget from "../components/Widget";
import ProgramPills from "../components/ProgramPills";
import DateRangePicker from "../components/DateRangePicker";
import EmptyState from "../components/EmptyState";
import StarStatusFilter, { DEFAULT_STAR_STATUS_FILTER, starStatusMatches, type StarStatusFilterValue } from "../components/StarStatusFilter";
import { SkeletonList } from "../components/Skeleton";
import LoadError from "@/app/components/LoadError";
import { useAuth } from "@/lib/auth/AuthProvider";
import { ApiError, describeApiError } from "@/lib/api/client";
import { useParticipants, usePrograms, useStarReport } from "@/lib/api/hooks";
import { participantsApi } from "@/lib/api/participants";
import { reportsApi } from "@/lib/api/reports";
import { presetRange, rangeSlug, rangeText, type DateRange, type RangePreset } from "@/lib/dateRange";
import { saveBlob } from "@/lib/files";
import { localDateKey } from "@/lib/format";
import { pathwaysReportPeriod } from "@/lib/pathwaysReports";
import { programTint } from "@/lib/programColor";
import {
  DEFAULT_SECTIONS, KIND_LABELS, SECTIONS, buildReport, hasNothing, reportFileName, staysOnOneLine,
  type Block, type ReportKind, type ReportSection,
} from "@/lib/starReport";
import { makeReportPdf } from "@/lib/starReportPdf";
import type { ParticipantSummaryDto } from "@/lib/types/api";

const PRESETS: Record<ReportKind, readonly RangePreset[]> = {
  annual: ["this-year", "last-year", "custom"],
  "six-month": ["last-6-months", "custom"],
  exit: ["all", "custom"],
  custom: ["this-month", "last-month", "this-quarter", "last-6-months", "this-year", "last-year", "all", "custom"],
};

/** The dates each kind starts on. In January to March, "annual" means the year that just ended. */
function defaultRange(kind: ReportKind, star: ParticipantSummaryDto | undefined): DateRange {
  if (kind === "exit") return presetRange("all");
  if (kind === "annual") return presetRange(new Date().getMonth() < 3 ? "last-year" : "this-year");
  if (kind === "custom") return presetRange("this-year");
  const track = star?.programTrack === "Pathways" || star?.secondaryProgramTrack === "Pathways" ? "Pathways" : "PartTime";
  const due = star ? pathwaysReportPeriod(star.startDate, track) : null;
  return due ? { preset: "custom", ...due } : presetRange("last-6-months");
}

type Outcome = "saved" | "exists";

/**
 * Files the PDF under the star's Documents. The name says what the report covers, so the same name
 * is the same report: it is skipped unless `replace` is set. A record left without its file (an
 * upload that dropped) is filled in, not duplicated.
 */
async function saveToDocuments(starId: string, title: string, starName: string, pdf: () => Promise<Blob>, replace = false): Promise<Outcome> {
  const name = title.slice(0, 100);
  const existing = (await participantsApi.listDocuments(starId)).filter((d) => d.documentType === name);
  const filled = existing.find((d) => d.hasFile);
  if (filled && !replace) return "exists";
  const file = new File([await pdf()], reportFileName(title, starName), { type: "application/pdf" });
  const record = filled ?? existing[0] ?? await participantsApi.createDocument(starId, { documentType: name, isComplete: true });
  try {
    await participantsApi.uploadDocumentFile(starId, record.id, file);
  } catch (err) {
    if (existing.length === 0) await participantsApi.deleteDocument(starId, record.id).catch(() => {});
    throw err;
  }
  return "saved";
}

type Bulk = { done: number; total: number; saved: number; already: number; empty: number; failed: string[]; stopped: boolean; running: boolean };

export default function StarReportTab({ showing, starId, onStar, initialKind, onBusy, onDownloaded }: {
  /** False while another tab covers it. What was typed stays; the report loads again on the way back. */
  showing: boolean;
  starId: string | null;
  onStar: (id: string | null) => void;
  initialKind: ReportKind;
  /** While files are being saved, leaving the tab would stop it, so the page locks the other tabs. */
  onBusy: (busy: boolean) => void;
  onDownloaded: (fileName: string, scope: string) => void;
}) {
  const { user } = useAuth();
  const starsQ = useParticipants();
  const programsQ = usePrograms();
  const stars = useMemo(() => starsQ.data ?? [], [starsQ.data]);
  const star = stars.find((s) => s.id === starId);

  const [kind, setKind] = useState<ReportKind>(initialKind);
  // Null = the usual dates for this kind and star. Set once someone changes them.
  const [picked, setPicked] = useState<DateRange | null>(null);
  const range = picked ?? defaultRange(kind, star);
  const [sections, setSections] = useState<ReadonlySet<ReportSection>>(() => new Set(DEFAULT_SECTIONS));
  // Typed for one star. Kept with their id so it can never carry over to the next one.
  const [leaving, setLeaving] = useState<{ starId: string; lastDay?: string; reason?: string } | null>(null);

  const [programId, setProgramId] = useState<string | null>(null);
  const [status, setStatus] = useState<StarStatusFilterValue>(DEFAULT_STAR_STATUS_FILTER);
  const listed = useMemo(
    () => stars
      .filter((s) => starStatusMatches(s.status, status) && (!programId || s.programId === programId || s.secondaryProgramId === programId))
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [stars, status, programId]);
  // Whoever was opened from a link stays pickable even when the filters leave them out.
  const options = star && !listed.includes(star) ? [star, ...listed] : listed;

  const reportQ = useStarReport(starId, range.from, range.to, showing);
  const mine = leaving?.starId === starId ? leaving : null;
  const lastDay = mine?.lastDay ?? reportQ.data?.lastPresentOn ?? "";
  const reason = mine?.reason ?? "";
  const madeBy = user?.fullName ?? "";
  const doc = useMemo(
    () => reportQ.data ? buildReport(reportQ.data, { kind, sections, madeBy, lastDay: lastDay || null, reason }) : null,
    [reportQ.data, kind, sections, madeBy, lastDay, reason]);

  // What gets saved is what is on screen, so wait while it is being checked for changes. A check that
  // fails, or waits for the internet to come back, keeps the old report in memory: that one is not ready.
  const ready = doc !== null && star !== undefined && reportQ.isSuccess && reportQ.fetchStatus === "idle";

  const [busy, setBusy] = useState<"save" | "download" | "bulk" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [askReplace, setAskReplace] = useState(false);
  const [askBulk, setAskBulk] = useState(false);
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const stop = useRef(false);

  // Leaving the page ends the run after the star being saved. Closing the tab asks first.
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    if (busy === null) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function begin(what: "save" | "download" | "bulk") {
    setBusy(what); onBusy(true); setMessage(null); setAskReplace(false); setAskBulk(false);
    if (what !== "bulk") setBulk(null);
  }
  const end = () => { setBusy(null); onBusy(false); };
  /** Anything that changes what the report says also clears what was said about the last one. */
  const changed = () => { setMessage(null); setAskReplace(false); setAskBulk(false); setBulk(null); };

  async function save(replace: boolean) {
    if (!doc || !star) return;
    begin("save");
    try {
      const outcome = await saveToDocuments(star.id, doc.title, doc.name, () => makeReportPdf(doc), replace);
      if (outcome === "exists") setAskReplace(true);
      else setMessage({ tone: "ok", text: `Saved “${doc.title}” to ${star.displayName}'s Documents.` });
    } catch (err) {
      setMessage({ tone: "bad", text: describeApiError(err, "Couldn't save the report. Refresh the page and try again.") });
    } finally { end(); }
  }

  async function download() {
    if (!doc || !star) return;
    begin("download");
    try {
      saveBlob(await makeReportPdf(doc), reportFileName(doc.title, doc.name));
      // The star's id, not their name: more people read the audit log than the reports.
      onDownloaded(`${kind}-report-${rangeSlug(range.from, range.to)}.pdf`, `Star ${star.id}, ${rangeText(range.from, range.to)}`);
    } catch {
      setMessage({ tone: "bad", text: "Couldn't make the PDF. Refresh the page and try again." });
    } finally { end(); }
  }

  async function saveAll() {
    const targets = listed;
    const run: Bulk = { done: 0, total: targets.length, saved: 0, already: 0, empty: 0, failed: [], stopped: false, running: true };
    begin("bulk");
    stop.current = false;
    let inARow = 0;
    for (const s of targets) {
      if (stop.current) { run.stopped = true; break; }
      setBulk({ ...run });
      try {
        const dates = datesFor(s);
        const data = await reportsApi.getStar(s.id, dates.from, dates.to);
        if (hasNothing(data)) run.empty++;
        else {
          const d = buildReport(data, { kind, sections, madeBy });
          if (await saveToDocuments(s.id, d.title, d.name, () => makeReportPdf(d)) === "saved") run.saved++;
          else run.already++;
        }
        inARow = 0;
      } catch (err) {
        run.failed.push(s.displayName);
        inARow++;
        // Signed out, no longer allowed, or the server is down: the rest would fail the same way.
        if ((err instanceof ApiError && (err.status === 401 || err.status === 403)) || inARow === 3) { run.done++; run.stopped = true; break; }
      }
      run.done++;
    }
    setBulk({ ...run, running: false });
    end();
  }

  // Six months run from each star's own start date, so one star's dates would be wrong for the rest.
  const ownDates = kind === "six-month" && picked === null;
  const datesFor = (s: ParticipantSummaryDto) => (ownDates ? defaultRange(kind, s) : range);
  // "Last 6 months" ends today every day, so there is nothing to wait for. The rest do finish.
  const isUnfinished = (r: DateRange) => r.preset !== "last-6-months" && r.to !== null && r.to >= localDateKey();
  const unfinished = listed.filter((s) => isUnfinished(datesFor(s))).length;
  // The dates are in the document's name: run tomorrow, these would be new reports, not the same ones.
  const movesDaily = listed.some((s) => { const d = datesFor(s); return (ownDates || d.preset !== "custom") && (d.to === null || d.to === localDateKey()); });

  return (
    <div className="rpt-star">
      <fieldset disabled={busy !== null} className="rpt-form">
        <legend className="sr-only">Star report settings</legend>
        <Widget id="setup-heading" title="Make a report" icon={<FileText className="ico ico--primary" />} bodyClass="widget-body--padded">
          <div className="rpt-fields">
            <label>
              Report
              <select value={kind} onChange={(e) => { setKind(e.target.value as ReportKind); setPicked(null); changed(); }}>
                {(Object.keys(KIND_LABELS) as ReportKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
            </label>

            <div className="rpt-pills">
              <ProgramPills programs={programsQ.data ?? []} value={programId} onChange={(id) => { setProgramId(id); changed(); }} allLabel="All programs" compact />
              <div style={{ marginTop: 8 }}><StarStatusFilter value={status} onChange={(v) => { setStatus(v); changed(); }} /></div>
            </div>

            <label>
              Star
              <select value={starId ?? ""} disabled={starsQ.isPending} onChange={(e) => { onStar(e.target.value || null); if (kind === "six-month") setPicked(null); changed(); }}>
                <option value="">{starsQ.isPending ? "Loading…" : `Pick a star (${listed.length} listed)`}</option>
                {options.map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}
              </select>
            </label>

            <DateRangePicker key={`${kind}:${starId}`} value={range} presets={PRESETS[kind]} disabled={busy !== null} onChange={(r) => { setPicked(r); changed(); }} />

            {kind === "exit" && starId && (
              <>
                <label>
                  Last day
                  <input type="date" value={lastDay} onChange={(e) => { setLeaving({ ...mine, starId, lastDay: e.target.value }); changed(); }} />
                </label>
                {!mine?.lastDay && reportQ.data?.lastPresentOn && <p className="rpt-hint">The last class or event they were marked present at. Change it if they left on another day.</p>}
                <label>
                  Reason for leaving (optional)
                  <input type="text" maxLength={300} value={reason} onChange={(e) => { setLeaving({ ...mine, starId, reason: e.target.value }); changed(); }} />
                </label>
              </>
            )}

            <div role="group" aria-label="What to include">
              <div className="rpt-group">Include</div>
              {SECTIONS.map((s) => (
                <label key={s.key} className="rpt-check">
                  <input type="checkbox" checked={sections.has(s.key)}
                    onChange={(e) => {
                      const next = new Set(sections);
                      if (e.target.checked) next.add(s.key); else next.delete(s.key);
                      setSections(next); changed();
                    }} />
                  <span>{s.label}{s.hint && <span className="ss-meta"> ({s.hint.toLowerCase()})</span>}</span>
                </label>
              ))}
              <p className="rpt-hint">Attendance totals and absence dates are always in. The allergies and medical fields on the profile, contacts and billing never are.</p>
            </div>

            <div className="rpt-actions">
              <button type="button" className="ss-btn ss-btn-primary" disabled={!ready} onClick={() => save(false)}>
                {busy === "save" ? <Loader2 className="ss-btn-icon rpt-spin" /> : <FolderDown className="ss-btn-icon" />}
                {busy === "save" ? "Saving…" : "Save to Documents"}
              </button>
              <button type="button" className="ss-btn" disabled={!ready} onClick={download}>
                {busy === "download" ? <Loader2 className="ss-btn-icon rpt-spin" /> : <Download className="ss-btn-icon" />}
                Download PDF
              </button>
            </div>

            <div aria-live="polite">
              {message && <div className={`ss-alert ${message.tone === "ok" ? "is-info" : "is-danger"}`}><span className="ss-alert-text">{message.text}</span></div>}
              {askReplace && doc && star && (
                <div className="ss-alert is-warning rpt-ask">
                  <span className="ss-alert-text">“{doc.title}” is already in {star.displayName}&apos;s Documents. Replace it with this one?</span>
                  <div className="rpt-actions">
                    <button type="button" className="ss-btn" disabled={!ready} onClick={() => save(true)}>Replace report</button>
                    <button type="button" className="ss-btn" onClick={() => setAskReplace(false)}>Keep the old one</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Widget>

        {kind !== "exit" && (
          <Widget id="bulk-heading" title="Save one for every star listed" icon={<Users className="ico ico--primary" />} bodyClass="widget-body--padded">
            <div className="rpt-fields">
              <p className="rpt-hint" style={{ margin: 0 }}>
                {ownDates
                  ? "Saves a 6-month report to each star's Documents. A Pathways star gets the six months that go with their start date; everyone else gets the last 6 months."
                  : `Saves the same report, for ${rangeText(range.from, range.to)}, to each star's Documents.`}{" "}
                Stars who already have it, or have nothing in those dates, are skipped.
              </p>
              {askBulk ? (
                <div className="ss-alert is-warning rpt-ask">
                  <span className="ss-alert-text">
                    Save a report for {listed.length === 1 ? "1 star" : `${listed.length} stars`}, {ownDates ? "each for their own six months" : `for ${rangeText(range.from, range.to)}`}? Keep this page open until it finishes.
                    {unfinished > 0 && (unfinished === listed.length
                      ? " Today is inside these dates, so you may want to wait until they are over."
                      : ` For ${unfinished} of them today is inside the dates, so you may want to wait until those are over.`)}
                  </span>
                  <div className="rpt-actions">
                    <button type="button" className="ss-btn" onClick={saveAll}>Save {listed.length} {listed.length === 1 ? "report" : "reports"}</button>
                    <button type="button" className="ss-btn" onClick={() => setAskBulk(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button type="button" className="ss-btn" style={{ alignSelf: "flex-start" }} disabled={listed.length === 0} onClick={() => { setMessage(null); setBulk(null); setAskBulk(true); }}>
                  <FolderDown className="ss-btn-icon" />Save for {listed.length === 1 ? "1 star" : `${listed.length} stars`}
                </button>
              )}
            </div>
          </Widget>
        )}
      </fieldset>

      <div className="rpt-side">
        {bulk && <BulkProgress bulk={bulk} today={movesDaily} onStop={() => { stop.current = true; setBulk((b) => b && { ...b, stopped: true }); }} />}
        {starsQ.isError && !starsQ.data ? (
          <LoadError title="Couldn't load the stars" error={starsQ.error} onRetry={() => starsQ.refetch()} />
        ) : !starId ? (
          <EmptyState icon={FileText} title="Pick a star to see their report" description="You can check it here before you save or download it." />
        ) : reportQ.isError ? (
          <LoadError title="Couldn't load this report" error={reportQ.error} onRetry={() => reportQ.refetch()} />
        ) : !doc ? (
          <div className="rpt-doc"><SkeletonList rows={8} /></div>
        ) : (
          <article className="rpt-doc" aria-labelledby="report-title">
            <p className="org">{doc.org}</p>
            <h2 id="report-title">{doc.title}</h2>
            <p className="who">{doc.name}</p>
            {doc.blocks.map((b, i) => <PreviewBlock key={i} block={b} />)}
          </article>
        )}
      </div>
    </div>
  );
}

function BulkProgress({ bulk, today, onStop }: { bulk: Bulk; today: boolean; onStop: () => void }) {
  const parts = [
    `Saved ${bulk.saved} ${bulk.saved === 1 ? "report" : "reports"}.`,
    bulk.already > 0 && `${bulk.already} already had it.`,
    bulk.empty > 0 && `${bulk.empty} had nothing in these dates.`,
  ].filter(Boolean).join(" ");
  return (
    <div className="rpt-doc rpt-bulk">
      {bulk.running ? (
        <>
          <div className="top">
            <span role="status">{bulk.stopped ? "Stopping after this one…" : `Saving ${Math.min(bulk.done + 1, bulk.total)} of ${bulk.total}…`}</span>
            <button type="button" className="ss-btn" onClick={onStop} disabled={bulk.stopped}>Stop saving</button>
          </div>
          <div className="ss-progress" role="progressbar" aria-label="Reports saved" aria-valuemin={0} aria-valuemax={bulk.total} aria-valuenow={bulk.done}>
            <div className="ss-progress-fill" style={{ width: `${(100 * bulk.done) / Math.max(1, bulk.total)}%`, background: "var(--primary)" }} />
          </div>
        </>
      ) : (
        <div role="status">
          <strong>{bulk.stopped ? `Stopped after ${bulk.done} of ${bulk.total}.` : "Finished."}</strong> {parts}
          {bulk.failed.length > 0 && <> Couldn&apos;t save: {bulk.failed.join(", ")}.</>}
          {(bulk.stopped || bulk.failed.length > 0) && (today
            ? <> Run it again today to finish the rest: the ones already saved are skipped. Tomorrow the dates change, and everyone would get a second report.</>
            : <> Run it again to finish the rest: the ones already saved are skipped.</>)}
        </div>
      )}
    </div>
  );
}

/** The same blocks the PDF draws, as real headings and tables. */
function PreviewBlock({ block: b }: { block: Block }) {
  switch (b.kind) {
    case "section":
      return <h3 style={b.color ? { borderBottomColor: programTint(b.color).accent } : undefined}>{b.text}</h3>;
    case "heading":
      return <h4>{b.text}</h4>;
    case "text":
      return <p className={b.muted ? "muted" : undefined}>{b.text}</p>;
    case "facts":
      return <dl className="rpt-facts">{b.rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
    case "table":
      return (
        <div className="tbl-scroll" tabIndex={0} role="group" aria-label="Table, scrolls sideways">
          <table>
            <thead><tr>{b.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={staysOnOneLine(b, c, j) ? "nowrap" : undefined}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
  }
}
