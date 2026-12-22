"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, Send, Trash2, X } from "lucide-react";
import { bugReportsApi } from "@/lib/api/bugReports";
import { describeApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { IMAGE_ACCEPT, MAX_UPLOAD_LABEL, formatBytes, imageProblem } from "@/lib/files";
import { recentFailures } from "@/lib/recentFailures";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { useEscapeKey } from "@/lib/useEscapeKey";

const fieldStyle: React.CSSProperties = { width: "100%" };
const optionalStyle: React.CSSProperties = { fontSize: 11, color: "var(--fg-tertiary)", fontWeight: 400 };

/** "1180 x 820, touch". iPads call themselves Macs, so touch is how an admin tells them apart. */
function screenSize(): string {
  const touch = navigator.maxTouchPoints > 1 ? ", touch" : "";
  return `${window.innerWidth} x ${window.innerHeight}${touch}`;
}

/**
 * "Report a problem", open to everyone who is signed in. It asks for as little as possible and
 * sends the rest itself: the page, the screen and what failed recently from here, the account
 * and its programs from the server.
 *
 * Render it OUTSIDE the sidebar <nav>: on tablets the drawer has a CSS transform, which would
 * trap a fixed-position child inside its 240px.
 */
export default function ReportProblemModal({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  // Read once: this is about the page they were on, not whatever happens while they type.
  const [page] = useState(() => window.location.pathname + window.location.search);
  const [failures] = useState(recentFailures);

  const [description, setDescription] = useState("");
  const [subject, setSubject] = useState("");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [shotProblem, setShotProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set once the text is saved, so retrying a failed screenshot cannot send a second report. */
  const [sentId, setSentId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const panelRef = useDialogFocus<HTMLDivElement>();
  const inputRef = useRef<HTMLInputElement>(null);
  useEscapeKey(onClose, !sending);

  // Free the preview when it is replaced, removed, or the form closes.
  const shotUrl = shot?.url;
  useEffect(() => () => { if (shotUrl) URL.revokeObjectURL(shotUrl); }, [shotUrl]);

  function pick(file: File) {
    const why = imageProblem(file);
    setShotProblem(why);
    setError(null);
    if (!why) setShot({ file, url: URL.createObjectURL(file) });
  }

  function handlePaste(e: React.ClipboardEvent) {
    if (sending || done) return;
    // Cells copied from Excel arrive as rich text plus a picture of the cells; they meant the
    // text. (Plain text alone proves nothing: a copied image file carries its own name as text.)
    if (e.clipboardData.types.includes("text/html") && e.clipboardData.getData("text/plain").trim()) return;
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (!image) return;
    e.preventDefault();
    pick(image);
  }

  const canSend = description.trim().length > 0 && !sending;

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    setError(null);

    let id = sentId;
    try {
      if (!id) {
        id = (await bugReportsApi.create({
          description: description.trim(),
          subject: subject.trim() || undefined,
          pagePath: page,
          screenSize: screenSize(),
          recentErrors: failures.length ? failures : undefined,
        })).id;
        setSentId(id);
      }
    } catch (err) {
      setError(describeApiError(err, "Your report didn't send. Check your connection and try again."));
      setSending(false);
      return;
    }

    try {
      if (shot) await bugReportsApi.uploadScreenshot(id, shot.file);
      setDone(true);
    } catch (err) {
      setError(`Your report was sent, but the screenshot wasn't. ${describeApiError(err, "Check your connection and try again.")}`);
    }
    setSending(false);
  }

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(43,42,38,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: "var(--space-4)" }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-problem-title"
        onPaste={handlePaste}
        style={{ background: "var(--surface)", borderRadius: "var(--r-lg)", width: "min(500px, 100%)", display: "flex", flexDirection: "column", border: "0.5px solid var(--border-hover)", maxHeight: "90vh" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "var(--space-3) var(--space-3) var(--space-3) var(--space-4)", borderBottom: "0.5px solid var(--border)", flexShrink: 0 }}>
          <h3 id="report-problem-title" style={{ fontSize: 15, fontWeight: 500, margin: 0 }}>Report a problem</h3>
          <button
            type="button" onClick={onClose} disabled={sending} aria-label="Close"
            style={{ background: "none", border: "none", cursor: sending ? "not-allowed" : "pointer", color: "var(--fg-tertiary)", width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "var(--r-sm)" }}
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        {done ? (
          <div style={{ padding: "var(--space-6) var(--space-4)", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", textAlign: "center" }}>
            <CheckCircle2 style={{ width: 28, height: 28, color: "var(--success)" }} aria-hidden="true" />
            <p role="status" style={{ margin: 0, fontSize: 14, maxWidth: 340, lineHeight: 1.5 }}>
              Thank you. Your report was sent to the admins, who will look into it.
            </p>
            <button type="button" className="ss-btn ss-btn-primary" onClick={onClose} autoFocus>Close</button>
          </div>
        ) : (
          <>
            <div style={{ padding: "var(--space-4)", display: "flex", flexDirection: "column", gap: "var(--space-4)", overflowY: "auto" }}>
              <div>
                <label htmlFor="report-what" className="ss-label" style={{ display: "block", marginBottom: 6 }}>
                  What happened? <span style={{ color: "var(--danger)", fontWeight: 400 }}>*</span>
                </label>
                <textarea
                  id="report-what" className="ss-input" rows={4} maxLength={4000} required autoFocus
                  placeholder="What were you trying to do, and what happened instead?"
                  value={description} disabled={sending || sentId !== null}
                  onChange={(e) => setDescription(e.target.value)}
                  style={{ ...fieldStyle, padding: "10px 12px", resize: "vertical", lineHeight: 1.5 }}
                />
              </div>

              <div>
                <label htmlFor="report-subject" className="ss-label" style={{ display: "block", marginBottom: 6 }}>
                  Which star, program or week? <span style={optionalStyle}>Optional</span>
                </label>
                <input
                  id="report-subject" className="ss-input" type="text" maxLength={300}
                  placeholder="e.g. Manteca PT, week of Dec 14"
                  value={subject} disabled={sending || sentId !== null}
                  onChange={(e) => setSubject(e.target.value)}
                  style={fieldStyle}
                />
              </div>

              <div>
                <div className="ss-label" style={{ marginBottom: 6 }}>Screenshot <span style={optionalStyle}>Optional</span></div>
                <input
                  ref={inputRef} type="file" accept={IMAGE_ACCEPT} hidden aria-label="Choose a screenshot"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = ""; // so choosing the same file again still fires
                    if (file) pick(file);
                  }}
                />
                {shot ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", border: "0.5px solid var(--border)", borderRadius: "var(--r-md)", padding: "var(--space-2)" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: URL; next/image cannot optimise it */}
                    <img src={shot.url} alt="Your screenshot" style={{ width: 88, height: 60, objectFit: "cover", borderRadius: "var(--r-sm)", background: "var(--bg-secondary)", flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shot.file.name}</div>
                      <div style={{ color: "var(--fg-tertiary)" }}>{formatBytes(shot.file.size)}</div>
                    </div>
                    <button type="button" className="ss-btn" onClick={() => setShot(null)} disabled={sending}>
                      <Trash2 className="ss-btn-icon" />Remove
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap" }}>
                    <button type="button" className="ss-btn" onClick={() => inputRef.current?.click()} disabled={sending}>
                      <ImagePlus className="ss-btn-icon" />Choose a picture
                    </button>
                    <span style={{ fontSize: 12, color: "var(--fg-tertiary)" }}>or paste one here. PNG or JPG, up to {MAX_UPLOAD_LABEL}.</span>
                  </div>
                )}
                {shotProblem && <div role="alert" style={{ marginTop: 6, fontSize: 12, color: "var(--danger-text)" }}>{shotProblem}</div>}
              </div>

              <p style={{ margin: 0, fontSize: 12, color: "var(--fg-secondary)", lineHeight: 1.5 }}>
                Sending as <strong style={{ fontWeight: 500, color: "var(--fg)" }}>{user?.fullName ?? "you"}</strong> from
                {" "}<strong style={{ fontWeight: 500, color: "var(--fg)", wordBreak: "break-all" }}>{page}</strong>.
                {" "}Your browser type and any recent errors go with it. Only admins can see reports.
              </p>
            </div>

            {error && (
              <div role="alert" style={{ margin: "0 var(--space-4) var(--space-3)", padding: "8px 12px", borderRadius: "var(--r-md)", background: "var(--danger-fill)", color: "var(--danger-text)", fontSize: 12, display: "flex", alignItems: "flex-start", gap: 6, lineHeight: 1.5 }}>
                <AlertCircle style={{ width: 13, height: 13, flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                {error}
              </div>
            )}

            <div style={{ padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end", flexShrink: 0 }}>
              {/* Once the text is saved there is nothing left to cancel. */}
              <button className="ss-btn" type="button" onClick={onClose} disabled={sending}>{sentId ? "Close" : "Cancel"}</button>
              <button
                className="ss-btn ss-btn-primary" type="button" onClick={handleSend}
                disabled={!canSend || (sentId !== null && !shot)}
                title={!description.trim() ? "Describe what happened to send the report" : undefined}
              >
                {sending ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" /> : <Send className="ss-btn-icon" />}
                {sending ? "Sending…" : sentId ? "Send screenshot again" : "Send report"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
