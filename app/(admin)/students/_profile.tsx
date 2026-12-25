"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { daysUntil, inDays, parseLocalDate } from "@/lib/format";
import { nextPathwaysReportDue } from "@/lib/pathwaysReports";
import {
  ArrowLeft,
  Pencil,
  Check,
  Trash2,
  Loader2,
  CalendarDays,
  User as UserIcon,
  GraduationCap,
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  MinusCircle,
  ShieldAlert,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { participantsApi } from "@/lib/api/participants";
import { ApiError, describeApiError } from "@/lib/api/client";
import { useMyPrograms, usePrograms, queryKeys } from "@/lib/api/hooks";
import { daysLabel, daysToApi, parseDays } from "@/lib/classDays";
import { useAuth } from "@/lib/auth/AuthProvider";
import TShirtSizeInput from "../components/TShirtSizeInput";
import ProgramPills from "../components/ProgramPills";
import ClassDaysPicker from "../components/ClassDaysPicker";
import { EmergencyContactsField, EmergencyContactsView, cleanContacts, draftFromContacts } from "../components/EmergencyContactsField";
import { raisesRenewalAlerts } from "@/lib/starStatus";
import { programTint } from "@/lib/programColor";
import ArtsProfileWidget from "./_arts_profile";
import TrackerWidget from "./_tracker";
import DocumentsWidget from "./_documents";
import type {
  ParticipantDetailDto,
  ProgramSummaryDto,
  UpdateParticipantDto,
  ParticipantStatus,
} from "@/lib/types/api";

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUSES: ParticipantStatus[] = ["Active", "Inquiry", "Prospective", "AuthPending", "Attention", "Former", "NotInterested"];

const STATUS_BADGE: Record<ParticipantStatus, { cls: string; icon: LucideIcon; label: string }> = {
  Active:      { cls: "is-active",      icon: CheckCircle2, label: "Active" },
  Prospective: { cls: "is-prospective", icon: Clock,        label: "Prospective" },
  Attention:   { cls: "is-attention",   icon: AlertCircle,  label: "Needs attention" },
  Former:      { cls: "is-former",      icon: MinusCircle,  label: "Former" },
  AuthPending: { cls: "is-authpending", icon: ShieldAlert,  label: "Auth pending" },
  Inquiry:     { cls: "is-inquiry",     icon: Clock,        label: "Inquiry" },
  NotInterested: { cls: "is-notinterested", icon: MinusCircle, label: "Not interested" },
};

function toInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function fmtDate(s: string): string {
  if (!s) return "—";
  return parseLocalDate(s).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

const inputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box",
  border: "0.5px solid var(--border-hover)", borderRadius: "var(--r-md)",
  padding: "8px 12px", fontSize: 13, color: "var(--fg)",
  background: "var(--surface)", outline: "none",
};

type Form = {
  fullName: string; preferredName: string; status: ParticipantStatus; programId: string; birthYear: string; sc: string;
  guardianName: string; guardianPhone: string; guardianEmail: string;
  referralSource: string; tShirtSize: string; authExpiry: string; intakeNotes: string;
  ippExpiry: string; dob: string; allergies: string; anaphylactic: boolean;
  areasOfConcern: string; scEmail: string; scPhone: string; remind: string;
  intakeDocs: boolean; diploma: "" | "yes" | "no"; secondaryProgramId: string;
  startDate: string; emergencyContacts: string[];
  sdp: "" | "yes" | "no"; sdpFms: string; sdpFacilitator: string; sdpFacilitatorEmail: string; sdpStartDate: string;
  /** Class days by program id, only the ones picked in this edit. An open tab must not put old days back. */
  classDays: Record<string, string[]>;
};

/** Their days don't fit the program's any more, so nothing uses them. */
function OldDays({ days, program }: { days: string; program: string }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 4, fontSize: 13, color: "var(--warning-text)" }}>
      <AlertTriangle aria-hidden="true" style={{ width: 14, height: 14, marginTop: 2, flexShrink: 0 }} />
      <span>Was {days}, but {program} has changed its days since. Until someone picks again, they are expected at every class.</span>
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function ParticipantProfile({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAdmin, canManage } = useAuth();

  const [detail, setDetail] = useState<ParticipantDetailDto | null>(null);
  // Cached + shared via React Query (#34).
  const programs: ProgramSummaryDto[] = usePrograms().data ?? [];
  // Class days can only be set by staff on that program (the API refuses anyone else).
  const myPrograms: ProgramSummaryDto[] = useMyPrograms().data ?? [];
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Form>({
    fullName: "", preferredName: "", status: "Active", programId: "", birthYear: "", sc: "",
    guardianName: "", guardianPhone: "", guardianEmail: "", referralSource: "", tShirtSize: "", authExpiry: "", intakeNotes: "",
    ippExpiry: "", dob: "", allergies: "", anaphylactic: false,
    areasOfConcern: "", scEmail: "", scPhone: "", remind: "", intakeDocs: false, diploma: "", secondaryProgramId: "",
    startDate: "", emergencyContacts: [""],
    sdp: "", sdpFms: "", sdpFacilitator: "", sdpFacilitatorEmail: "", sdpStartDate: "",
    classDays: {},
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Set by the save that made them Former: that is when the exit report is due.
  const [justLeft, setJustLeft] = useState(false);

  useEffect(() => {
    let active = true;
    participantsApi.getById(id)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        setForm(formFrom(d));
      })
      .catch(() => { if (active) setMissing(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  function formFrom(d: ParticipantDetailDto): Form {
    return {
      fullName: d.fullName,
      preferredName: d.preferredName ?? "",
      status: d.status,
      programId: d.programId,
      birthYear: d.birthYear != null ? String(d.birthYear) : "",
      sc: d.serviceCoordinator ?? "",
      guardianName: d.guardianName ?? "",
      guardianPhone: d.guardianPhone ?? "",
      guardianEmail: d.guardianEmail ?? "",
      referralSource: d.referralSource ?? "",
      tShirtSize: d.tShirtSize ?? "",
      authExpiry: d.authorizationExpiry ?? "",
      intakeNotes: d.intakeNotes ?? "",
      ippExpiry: d.ippExpiry ?? "",
      dob: d.dateOfBirth ?? "",
      allergies: d.allergies ?? "",
      anaphylactic: d.allergyAnaphylactic,
      areasOfConcern: d.areasOfConcern ?? "",
      scEmail: d.serviceCoordinatorEmail ?? "",
      scPhone: d.serviceCoordinatorPhone ?? "",
      remind: d.contactInRemind ?? "",
      intakeDocs: d.intakeDocsSubmitted,
      diploma: d.hasHighSchoolDiploma === null ? "" : d.hasHighSchoolDiploma ? "yes" : "no",
      secondaryProgramId: d.secondaryProgramId ?? "",
      startDate: d.startDate,
      emergencyContacts: draftFromContacts(d.emergencyContacts),
      sdp: d.isSdpClient === null ? "" : d.isSdpClient ? "yes" : "no",
      sdpFms: d.sdpFmsName ?? "",
      sdpFacilitator: d.sdpIndependentFacilitator ?? "",
      sdpFacilitatorEmail: d.sdpIndependentFacilitatorEmail ?? "",
      sdpStartDate: d.sdpStartDate ?? "",
      classDays: {},
    };
  }

  // Teachers may change only the intake notes. Their own small edit mode, separate from the
  // management "Edit profile" flow, so a teacher never sees fields they cannot save.
  const [notesEditing, setNotesEditing] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSaving, setNotesSaving] = useState(false);

  function startNotesEdit() { setNotesDraft(detail?.intakeNotes ?? ""); setError(null); setNotesEditing(true); }
  async function saveNotes() {
    if (!detail) return;
    setNotesSaving(true);
    setError(null);
    try {
      const updated = await participantsApi.updateIntakeNotes(id, { intakeNotes: notesDraft.trim() });
      setDetail(updated);
      setForm(formFrom(updated));
      setNotesEditing(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.participants });
    } catch (err) {
      setError(describeApiError(err, "Could not save the notes — try again."));
    } finally {
      setNotesSaving(false);
    }
  }

  function startEdit() { if (detail) setForm(formFrom(detail)); setError(null); setEditing(true); }
  function cancelEdit() { if (detail) setForm(formFrom(detail)); setError(null); setEditing(false); }

  const canSave = form.fullName.trim().length > 0 && form.programId !== "";

  async function save() {
    if (!detail || !canSave) return;
    setSaving(true);
    setError(null);
    const dto: UpdateParticipantDto = {
      fullName: form.fullName.trim(),
      preferredName: form.preferredName.trim(),
      initials: toInitials(form.fullName),
      programId: form.programId,
      status: form.status,
      birthYear: form.birthYear ? parseInt(form.birthYear, 10) : undefined,
      serviceCoordinator: form.sc.trim(),
      guardianName: form.guardianName.trim(),
      guardianPhone: form.guardianPhone.trim(),
      guardianEmail: form.guardianEmail.trim(),
      referralSource: form.referralSource.trim(),
      tShirtSize: form.tShirtSize,
      intakeNotes: form.intakeNotes.trim(),
      authorizationExpiry: form.authExpiry || undefined,
      clearAuthorizationExpiry: !form.authExpiry,
      ippExpiry: form.ippExpiry || undefined,
      clearIppExpiry: !form.ippExpiry,
      dateOfBirth: form.dob || undefined,
      allergies: form.allergies.trim(),
      allergyAnaphylactic: form.anaphylactic,
      areasOfConcern: form.areasOfConcern.trim(),
      serviceCoordinatorEmail: form.scEmail.trim(),
      serviceCoordinatorPhone: form.scPhone.trim(),
      contactInRemind: form.remind.trim(),
      intakeDocsSubmitted: form.intakeDocs,
      hasHighSchoolDiploma: form.diploma === "" ? undefined : form.diploma === "yes",
      secondaryProgramId: form.secondaryProgramId || undefined,
      clearSecondaryProgram: !form.secondaryProgramId,
      startDate: form.startDate || undefined,
      // Always sent: the list replaces what is stored, and an empty list clears it.
      emergencyContacts: cleanContacts(form.emergencyContacts),
      isSdpClient: form.sdp === "" ? undefined : form.sdp === "yes",
      sdpFmsName: form.sdp === "yes" ? form.sdpFms.trim() : "",
      sdpIndependentFacilitator: form.sdp === "yes" ? form.sdpFacilitator.trim() : "",
      sdpIndependentFacilitatorEmail: form.sdp === "yes" ? form.sdpFacilitatorEmail.trim() : "",
      sdpStartDate: form.sdp === "yes" && form.sdpStartDate ? form.sdpStartDate : undefined,
      clearSdpStartDate: !(form.sdp === "yes" && form.sdpStartDate),
      // A program that was picked and then dropped again keeps its days out of this save.
      programDays: Object.entries(form.classDays)
        .filter(([programId]) => programId === form.programId || programId === form.secondaryProgramId)
        .map(([programId, days]) => ({ programId, days: daysToApi(days) })),
    };
    try {
      const updated = await participantsApi.update(id, dto);
      setJustLeft(updated.status === "Former" && (justLeft || detail.status !== "Former"));
      setDetail(updated);
      setForm(formFrom(updated));
      setEditing(false);
      // The list page and dashboard hold copies of this row (#34).
      queryClient.invalidateQueries({ queryKey: queryKeys.participants });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      // Prefer the server's reason (a validation limit reads better than "could not save").
      setError(describeApiError(err, "Could not save changes — try again."));
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    setDeleting(true);
    try {
      await participantsApi.remove(id);
      // Drop the cached lists before navigating, or the Stars page shows the star for
      // another minute and the report reads "delete didn't work".
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.participants }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["program-detail"] }),
      ]);
      router.push("/students");
    } catch (err) {
      setDeleting(false);
      setDeleteOpen(false);
      setError(err instanceof ApiError && err.status === 403
        ? "Only an admin can remove a star."
        : describeApiError(err, "Could not remove this star — try again."));
    }
  }

  // ── Loading / missing states ──────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="adm-main">
        <div className="adm-content" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "50vh", color: "var(--fg-tertiary)" }}>
          <Loader2 style={{ width: 22, height: 22, animation: "spin 1s linear infinite" }} />        </div>
      </div>
    );
  }

  if (missing || !detail) {
    return (
      <div className="adm-main">
        <div className="adm-content" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "50vh", gap: 10, textAlign: "center" }}>
          <AlertCircle style={{ width: 26, height: 26, color: "var(--fg-tertiary)" }} />
          <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0 }}>Star not found</h2>
          <p style={{ fontSize: 13, color: "var(--fg-tertiary)" }}>This star may have been removed.</p>
          <Link href="/students" className="ss-btn"><ArrowLeft className="ss-btn-icon" />Back to stars</Link>
        </div>
      </div>
    );
  }

  const tintOf = (programId: string | null) => programTint(programs.find((p) => p.id === programId)?.colorHex);
  const tint = tintOf(detail.programId);
  const badge = STATUS_BADGE[detail.status];
  const BadgeIcon = badge.icon;
  const reportDue = nextPathwaysReportDue(detail.startDate, detail.programTrack);

  // ── View / edit fields ──────────────────────────────────────────────────────
  // Expiry within a month shows amber; past-due shows red — matches the client's
  // "notify a month in advance" rule (in-app only). Someone who has left keeps the plain date.
  const authExpiryView = (iso: string | null) => {
    if (!iso) return "—";
    if (!raisesRenewalAlerts(detail.status)) return fmtDate(iso);
    const days = daysUntil(iso);
    const label = fmtDate(iso);
    if (days !== null && days < 0)
      return <span className="ss-date-expired"><AlertTriangle />Expired {label}</span>;
    if (days !== null && days <= 31)
      return <span className="ss-date-expiring"><AlertTriangle />{label} · {inDays(days)}</span>;
    return label;
  };

  const field = (label: string, view: React.ReactNode, edit: React.ReactNode) => (
    <div>
      <div className="ss-label" style={{ marginBottom: 6 }}>{label}</div>
      {editing ? edit : <div style={{ fontSize: 14, color: "var(--fg)" }}>{view}</div>}
    </div>
  );

  const inOne = !detail.secondaryProgramId;
  const classDaysView = (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {detail.programDays.map((d) => {
        const name = d.programId === detail.programId ? detail.programName : detail.secondaryProgramName;
        const label = daysLabel(parseDays(d.days));
        return (
          <div key={d.programId}>
            {!inOne && <span style={{ color: "var(--fg-secondary)" }}>{name} · </span>}
            {d.ignored || !label ? "Every class day" : label}
            {d.ignored && <OldDays days={label} program={name ?? "The program"} />}
          </div>
        );
      })}
    </div>
  );
  const classDaysEdit = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {[form.programId, form.secondaryProgramId].filter(Boolean).map((pid) => {
        const saved = detail.programDays.find((d) => d.programId === pid);
        const savedDays = parseDays(saved?.days);
        const mine = myPrograms.find((p) => p.id === pid);
        const name = programs.find((p) => p.id === pid)?.name ?? "This program";
        const picked = form.classDays[pid];
        // Not in this program yet, so the API hasn't said which days they had if they were in it before.
        // Those would hold again, so no answer is shown as chosen.
        const joining = !saved && !picked && parseDays(programs.find((p) => p.id === pid)?.meetingDays).length > 0;
        return (
          <div key={pid}>
            {form.secondaryProgramId && <div style={{ fontSize: 13, color: "var(--fg-secondary)", marginBottom: 4 }}>{name}</div>}
            {mine
              ? <ClassDaysPicker program={mine} value={picked ?? (!saved ? null : saved.ignored ? [] : savedDays)}
                  onChange={(days) => setForm((f) => {
                    const classDays = { ...f.classDays, [pid]: days ?? [] };
                    if (!days && !saved) delete classDays[pid];
                    return { ...f, classDays };
                  })} />
              : <span style={{ fontSize: 13 }}>{!joining && `${saved?.ignored ? "Every class day" : daysLabel(savedDays) || "Every class day"} `}<span style={{ color: "var(--fg-secondary)" }}>(only staff on {name} can change this)</span></span>}
            {joining && <div style={{ fontSize: 13, color: "var(--fg-secondary)", marginTop: 4 }}>Every class day, or the days they had in {name} before.{mine && " Pick to change that."}</div>}
            {saved?.ignored && !picked && <OldDays days={daysLabel(savedDays)} program={name} />}
          </div>
        );
      })}
      {[form.programId, form.secondaryProgramId].some((pid) => parseDays(myPrograms.find((p) => p.id === pid)?.meetingDays).length > 0) && (
        <div style={{ fontSize: 12, color: "var(--fg-secondary)" }}>From today on, attendance starts them as Not scheduled on the other days. Classes already past keep their marks.</div>
      )}
    </div>
  );

  return (
    <>

      <div className="adm-main">
        <div className="adm-topbar">
          <div className="titles">
            <Link href="/students" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--fg-tertiary)", textDecoration: "none", marginBottom: 2 }}>
              <ArrowLeft style={{ width: 13, height: 13 }} />Stars
            </Link>
            <h1>{detail.displayName}</h1>
          </div>
          <div className="right" style={{ display: "flex", gap: 8 }}>
            {editing ? (
              <>
                <button className="ss-btn" type="button" onClick={cancelEdit} disabled={saving}>Cancel</button>
                <button className="ss-btn ss-btn-primary" type="button" onClick={save} disabled={!canSave || saving}>
                  {saving ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Check className="ss-btn-icon" />}
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </>
            ) : notesEditing ? (
              <>
                <button className="ss-btn" type="button" onClick={() => setNotesEditing(false)} disabled={notesSaving}>Cancel</button>
                <button className="ss-btn ss-btn-primary" type="button" onClick={saveNotes} disabled={notesSaving}>
                  {notesSaving ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Check className="ss-btn-icon" />}
                  {notesSaving ? "Saving…" : "Save notes"}
                </button>
              </>
            ) : (
              <>
                {isAdmin && (
                  <button className="ss-btn" type="button" onClick={() => setDeleteOpen(true)} style={{ color: "var(--danger)" }}>
                    <Trash2 className="ss-btn-icon" />Delete
                  </button>
                )}
                {isAdmin && (
                  <Link className="ss-btn" href={`/reports?star=${id}${detail.status === "Former" ? "&kind=exit" : ""}`}>
                    <FileText className="ss-btn-icon" />Make a report
                  </Link>
                )}
                {canManage ? (
                  <button className="ss-btn ss-btn-primary" type="button" onClick={startEdit}>
                    <Pencil className="ss-btn-icon" />Edit profile
                  </button>
                ) : (
                  <button className="ss-btn ss-btn-primary" type="button" onClick={startNotesEdit}>
                    <Pencil className="ss-btn-icon" />Edit notes
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="adm-content" style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)", maxWidth: 760 }}>
          {error && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: "var(--r-md)", background: "var(--danger-fill, #fce8e8)", color: "var(--danger)", fontSize: 13 }}>
              <AlertCircle style={{ width: 15, height: 15, flexShrink: 0 }} />{error}
            </div>
          )}

          {justLeft && (
            <div className="ss-alert is-info" role="status">
              <FileText />
              <span className="ss-alert-text">
                {detail.displayName} is now Former. {isAdmin ? "Save an exit report while the details are fresh." : "Ask an admin to save the exit report."}
              </span>
              {isAdmin && <Link className="ss-alert-action" style={{ color: "inherit", textDecoration: "underline" }} href={`/reports?star=${id}&kind=exit`}>Make the exit report</Link>}
            </div>
          )}

          {/* identity header */}
          <div className="widget">
            <div className="widget-body" style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <span className="ss-avatar" style={{ width: 52, height: 52, fontSize: 17, background: tint.fill, color: tint.text, border: `0.5px solid ${tint.border}`, flexShrink: 0 }}>
                {detail.initials}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 500 }}>{detail.displayName}</div>
                <div style={{ fontSize: 13, color: "var(--fg-secondary)", display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <span className="ss-dot" style={{ background: tint.accent }} />{detail.programName}
                </div>
              </div>
              <span className={`ss-badge ${badge.cls}`} style={{ flexShrink: 0 }}>
                <BadgeIcon />{badge.label}
              </span>
            </div>
          </div>

          {/* details */}
          <div className="widget">
            <div className="widget-head">
              <UserIcon className="ico" style={{ color: "var(--primary)" }} />
              <h3>Star details</h3>
            </div>
            <div className="widget-body" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)" }}>
              {field(
                "Full name",
                detail.fullName,
                <input type="text" value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Preferred name",
                detail.preferredName || "—",
                <input type="text" value={form.preferredName} maxLength={100} placeholder="What they go by in class" onChange={(e) => setForm((f) => ({ ...f, preferredName: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Status",
                <span className={`ss-badge ${badge.cls}`}><BadgeIcon />{badge.label}</span>,
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {STATUSES.map((s) => (
                    <button key={s} type="button" className={`ss-chip${form.status === s ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, status: s }))}>
                      {STATUS_BADGE[s].label}
                    </button>
                  ))}
                </div>
              )}

              {field(
                "Program",
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="ss-dot" style={{ background: tint.accent }} />{detail.programName}</span>,
                <ProgramPills
                  programs={programs}
                  value={form.programId || null}
                  onChange={(pid) => setForm((f) => ({ ...f, programId: pid ?? f.programId, secondaryProgramId: f.secondaryProgramId === pid ? "" : f.secondaryProgramId }))}
                />
              )}

              {field(
                "Date of birth",
                detail.dateOfBirth ? fmtDate(detail.dateOfBirth) : detail.birthYear ? `b. ${detail.birthYear}` : "—",
                <input type="date" value={form.dob} onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Also enrolled in",
                detail.secondaryProgramName
                  ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="ss-dot" style={{ background: tintOf(detail.secondaryProgramId).accent }} />{detail.secondaryProgramName}</span>
                  : "—",
                <ProgramPills
                  programs={programs}
                  value={form.secondaryProgramId || null}
                  onChange={(pid) => setForm((f) => ({ ...f, secondaryProgramId: pid ?? "" }))}
                  allLabel="None"
                  exclude={form.programId ? [form.programId] : []}
                />
              )}

              <div style={{ gridColumn: "1 / -1" }}>
                {field("Class days", classDaysView, classDaysEdit)}
              </div>

              {field(
                "Service coordinator",
                detail.serviceCoordinator || "—",
                <input type="text" value={form.sc} placeholder="e.g. R. Alvarez" onChange={(e) => setForm((f) => ({ ...f, sc: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Start date",
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <CalendarDays style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />{fmtDate(detail.startDate)}
                </span>,
                <input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} style={inputStyle} />
              )}

              {/* read-only facts */}

              <div>
                <div className="ss-label" style={{ marginBottom: 6 }}>Attendance</div>
                <div style={{ fontSize: 14, color: "var(--fg)", display: "flex", alignItems: "center", gap: 6 }}>
                  <GraduationCap style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />{detail.attendanceRatePct === null ? "Nothing marked yet" : `${detail.attendanceRatePct}%`}
                </div>
              </div>

              {reportDue && (
                <div>
                  <div className="ss-label" style={{ marginBottom: 6 }}>Next Pathways report</div>
                  <div style={{ fontSize: 14, color: "var(--fg)", display: "flex", alignItems: "center", gap: 6 }}>
                    <CalendarDays style={{ width: 14, height: 14, color: "var(--fg-tertiary)" }} />
                    {reportDue.daysUntil <= 31 ? (
                      <span className="ss-date-expiring"><AlertTriangle />{reportDue.label} · {fmtDate(reportDue.due)} · {inDays(reportDue.daysUntil)}</span>
                    ) : (
                      <span>{reportDue.label} · {fmtDate(reportDue.due)}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* intake information */}
          <div className="widget">
            <div className="widget-head">
              <FileText className="ico" style={{ color: "var(--primary)" }} />
              <h3>Intake information</h3>
            </div>
            <div className="widget-body" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)" }}>
              {field(
                "Guardian name",
                detail.guardianName || "—",
                <input type="text" value={form.guardianName} placeholder="e.g. Maria Rivera" onChange={(e) => setForm((f) => ({ ...f, guardianName: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Guardian phone",
                detail.guardianPhone || "—",
                <input type="tel" value={form.guardianPhone} placeholder="(209) 555-0100" onChange={(e) => setForm((f) => ({ ...f, guardianPhone: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Guardian email",
                detail.guardianEmail || "—",
                <input type="email" value={form.guardianEmail} placeholder="name@email.com" onChange={(e) => setForm((f) => ({ ...f, guardianEmail: e.target.value }))} style={inputStyle} />
              )}

              <div style={{ gridColumn: "1 / -1" }}>
                {field(
                  "Emergency contacts",
                  <EmergencyContactsView contacts={detail.emergencyContacts} />,
                  <EmergencyContactsField value={form.emergencyContacts} onChange={(next) => setForm((f) => ({ ...f, emergencyContacts: next }))} inputStyle={inputStyle} />
                )}
              </div>

              {field(
                "Referral source",
                detail.referralSource || "—",
                <input type="text" value={form.referralSource} placeholder="e.g. VMRC, word of mouth" onChange={(e) => setForm((f) => ({ ...f, referralSource: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "T-shirt size",
                detail.tShirtSize || "—",
                <TShirtSizeInput value={form.tShirtSize} onChange={(v) => setForm((f) => ({ ...f, tShirtSize: v }))} style={{ ...inputStyle, width: "60%" }} />
              )}

              {field(
                "POS / Authorization expires",
                authExpiryView(detail.authorizationExpiry),
                <input type="date" value={form.authExpiry} onChange={(e) => setForm((f) => ({ ...f, authExpiry: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "IPP expires",
                authExpiryView(detail.ippExpiry),
                <input type="date" value={form.ippExpiry} onChange={(e) => setForm((f) => ({ ...f, ippExpiry: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Allergies",
                detail.allergies ? <span>{detail.allergies}{detail.allergyAnaphylactic && <span className="ss-badge is-attention" style={{ marginLeft: 6 }}><AlertTriangle />Anaphylactic</span>}</span> : "—",
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input type="text" value={form.allergies} placeholder="e.g. Wheat & gluten" onChange={(e) => setForm((f) => ({ ...f, allergies: e.target.value }))} style={inputStyle} />
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--fg-secondary)", cursor: "pointer" }}>
                    <input type="checkbox" checked={form.anaphylactic} onChange={(e) => setForm((f) => ({ ...f, anaphylactic: e.target.checked }))} />
                    Anaphylactic
                  </label>
                </div>
              )}

              {field(
                "Areas of concern",
                detail.areasOfConcern || "—",
                <input type="text" value={form.areasOfConcern} placeholder="e.g. Sensitive - fire alarm" onChange={(e) => setForm((f) => ({ ...f, areasOfConcern: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "SC email",
                detail.serviceCoordinatorEmail || "—",
                <input type="email" value={form.scEmail} placeholder="name@vmrc.net" onChange={(e) => setForm((f) => ({ ...f, scEmail: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "SC phone",
                detail.serviceCoordinatorPhone || "—",
                <input type="tel" value={form.scPhone} placeholder="(209) 555-0100" onChange={(e) => setForm((f) => ({ ...f, scPhone: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "Contact in Remind",
                detail.contactInRemind || "—",
                <input type="text" value={form.remind} placeholder="Who's set up, and when" onChange={(e) => setForm((f) => ({ ...f, remind: e.target.value }))} style={inputStyle} />
              )}

              {field(
                "SDP client",
                detail.isSdpClient === null ? "—" : detail.isSdpClient ? "Yes" : "No",
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" className={`ss-chip${form.sdp === "yes" ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, sdp: "yes" }))}>Yes</button>
                  <button type="button" className={`ss-chip${form.sdp === "no" ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, sdp: "no" }))}>No</button>
                  <button type="button" className={`ss-chip${form.sdp === "" ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, sdp: "" }))}>Not recorded</button>
                </div>
              )}

              {(editing ? form.sdp === "yes" : detail.isSdpClient === true) && (
                <>
                  {field(
                    "FMS",
                    detail.sdpFmsName || "—",
                    <input type="text" value={form.sdpFms} placeholder="Financial Management Service" onChange={(e) => setForm((f) => ({ ...f, sdpFms: e.target.value }))} style={inputStyle} />
                  )}
                  {field(
                    "Independent Facilitator",
                    detail.sdpIndependentFacilitator || "—",
                    <input type="text" value={form.sdpFacilitator} placeholder="Name" onChange={(e) => setForm((f) => ({ ...f, sdpFacilitator: e.target.value }))} style={inputStyle} />
                  )}
                  {field(
                    "Independent Facilitator email",
                    detail.sdpIndependentFacilitatorEmail ? <a href={`mailto:${detail.sdpIndependentFacilitatorEmail}`} style={{ color: "var(--primary)" }}>{detail.sdpIndependentFacilitatorEmail}</a> : "—",
                    <input type="email" value={form.sdpFacilitatorEmail} placeholder="name@email.com" onChange={(e) => setForm((f) => ({ ...f, sdpFacilitatorEmail: e.target.value }))} style={inputStyle} />
                  )}
                  {field(
                    "SDP start date",
                    detail.sdpStartDate ? fmtDate(detail.sdpStartDate) : "—",
                    <input type="date" value={form.sdpStartDate} onChange={(e) => setForm((f) => ({ ...f, sdpStartDate: e.target.value }))} style={inputStyle} />
                  )}
                </>
              )}

              {field(
                "Intake docs submitted",
                detail.intakeDocsSubmitted ? <span className="ss-badge is-active"><CheckCircle2 />Yes</span> : <span className="ss-badge is-attention"><AlertCircle />No</span>,
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" className={`ss-chip${form.intakeDocs ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, intakeDocs: true }))}>Yes</button>
                  <button type="button" className={`ss-chip${!form.intakeDocs ? " is-active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setForm((f) => ({ ...f, intakeDocs: false }))}>No</button>
                </div>
              )}

              {field(
                "High school diploma",
                detail.hasHighSchoolDiploma === null ? "—" : detail.hasHighSchoolDiploma ? "Yes" : "No",
                <select value={form.diploma} onChange={(e) => setForm((f) => ({ ...f, diploma: e.target.value as Form["diploma"] }))} style={{ ...inputStyle, width: "60%" }}>
                  <option value="">Not recorded</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              )}

              <div style={{ gridColumn: "1 / -1", minWidth: 0 }}>
                {field(
                  "Intake notes",
                  // pre-wrap keeps the paragraphs the intake worker typed; overflowWrap stops a
                  // long unbroken string (a URL, a run of digits) pushing the card wider.
                  notesEditing
                    ? <textarea value={notesDraft} rows={6} autoFocus placeholder="Anything worth remembering from intake…" onChange={(e) => setNotesDraft(e.target.value)} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} />
                    : detail.intakeNotes
                      ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{detail.intakeNotes}</div>
                      : "—",
                  <textarea value={form.intakeNotes} rows={6} placeholder="Anything worth remembering from intake…" onChange={(e) => setForm((f) => ({ ...f, intakeNotes: e.target.value }))} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} />
                )}
              </div>
            </div>
          </div>

          {/* arts profile (Student Frame) */}
          <ArtsProfileWidget participantId={id} />

          {/* weekly tracker (monthly data + month-end levels) — framework follows enrollment */}
          {/* The program's Track setting decides the framework (no more slug guessing). Pathways
              leads when a star is dual-enrolled — the profile shows Pathways data, and the
              Part-time grid is one chip away here or on the Weekly Data page (client, Sep 2026). */}
          <TrackerWidget
            key={`${detail.programTrack}-${detail.secondaryProgramTrack ?? ""}`}
            participantId={id}
            tracks={[...new Set(
              [detail.programTrack, detail.secondaryProgramTrack]
                .filter((t): t is import("@/lib/types/api").ProgramTrack => !!t)
            )].sort((a, b) => (a === "Pathways" ? -1 : b === "Pathways" ? 1 : 0))}
          />

          {/* documents — intake paperwork with attached scans. Admin-only (client rule): the
              API refuses the document endpoints to everyone else, so don't show the widget. */}
          {isAdmin && <DocumentsWidget key={id} participantId={id} initial={detail.documents} />}
        </div>
      </div>

      {/* delete confirm */}
      {deleteOpen && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(43,42,38,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: "var(--space-4)" }}
        >
          <div style={{ background: "var(--surface)", borderRadius: "var(--r-lg)", width: "min(400px, 100%)", border: "0.5px solid var(--border-hover)" }}>
            <div style={{ padding: "var(--space-4)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <span style={{ display: "inline-flex", width: 32, height: 32, borderRadius: "50%", background: "var(--danger-fill, #fce8e8)", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Trash2 style={{ width: 16, height: 16, color: "var(--danger)" }} />
                </span>
                <h3 style={{ fontSize: 15, fontWeight: 500, margin: 0 }}>Remove star?</h3>
              </div>
              <p style={{ fontSize: 13, color: "var(--fg-secondary)", lineHeight: 1.5, margin: 0 }}>
                <strong>{detail.displayName}</strong> will be removed from every list, roster and report. Their attendance and progress history stays on record for auditing.
              </p>
              <p style={{ fontSize: 13, color: "var(--fg-secondary)", lineHeight: 1.5, margin: "10px 0 0" }}>
                A report can&apos;t be made for someone who has been removed. If they are leaving, <Link href={`/reports?star=${id}&kind=exit`} style={{ color: "var(--primary-text)" }}>make the exit report</Link>{" "}first and download a copy. Their Documents can&apos;t be opened afterwards.
              </p>
            </div>
            <div style={{ padding: "var(--space-3) var(--space-4)", borderTop: "0.5px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="ss-btn" type="button" onClick={() => setDeleteOpen(false)} disabled={deleting}>Cancel</button>
              <button className="ss-btn" type="button" onClick={doDelete} disabled={deleting} style={{ background: "var(--danger)", color: "#fff", borderColor: "var(--danger)" }}>
                {deleting ? <Loader2 className="ss-btn-icon" style={{ animation: "spin 1s linear infinite" }} /> : <Trash2 className="ss-btn-icon" />}
                {deleting ? "Removing…" : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
