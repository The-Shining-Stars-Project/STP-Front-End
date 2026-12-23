import { daysUntil, inDays, longDate, shortDate } from "@/lib/format";
import { nextPathwaysReportDue } from "@/lib/pathwaysReports";
import { raisesRenewalAlerts } from "@/lib/starStatus";
import type { HiddenAlertDto, ParticipantSummaryDto, StaffSummaryDto } from "@/lib/types/api";

export type DashboardAlert = {
  /** Names a dated alert so it can be dismissed. Null for a running total ("3 prospective stars"). */
  key: string | null;
  severity: "danger" | "warning" | "info";
  txt: string;
  sub: string;
  act: string;
  href: string;
};

export type HiddenAlert = DashboardAlert & { key: string; hiddenUntil: string };

/**
 * The key says what the alert is about, its date, and whether that date has passed. So a dismissed
 * alert comes back by itself when it matters: a renewed date or an actual lapse is a new key.
 * (The API adds a time limit on top; see AlertDismissalService.)
 */
function alertKey(kind: "pos" | "ipp" | "training" | "report", id: string, iso: string, expired: boolean) {
  return `${kind}:${id}:${iso.slice(0, 10)}:${expired ? "expired" : "due"}`;
}

const stars = (n: number) => `${n} star${n === 1 ? "" : "s"}`;

/**
 * Dates that need someone. Stars' POS and IPP come first (billing, legal), then reports and staff
 * training: a pile of lapsed staff paperwork must not push a star's authorization out of sight.
 * Within each, longest overdue first.
 */
function datedAlerts(participants: ParticipantSummaryDto[], staff: StaffSummaryDto[]): (DashboardAlert & { key: string })[] {
  const out: (DashboardAlert & { key: string; daysLeft: number; rank: 0 | 1 })[] = [];

  for (const p of participants) {
    // POS authorizations and IPPs expiring within a month, or already expired.
    if (raisesRenewalAlerts(p.status)) {
      for (const [kind, iso, label] of [["pos", p.authorizationExpiry, "POS authorization"], ["ipp", p.ippExpiry, "IPP"]] as const) {
        if (!iso) continue;
        const daysLeft = daysUntil(iso);
        if (daysLeft > 31) continue;
        out.push({
          key: alertKey(kind, p.id, iso, daysLeft < 0),
          rank: 0,
          daysLeft,
          severity: daysLeft < 0 ? "danger" : "warning",
          txt: daysLeft < 0 ? `${p.displayName} — ${label} expired` : `${p.displayName} — ${label} expires ${inDays(daysLeft)}`,
          sub: `${p.programName} · renew ${label}`,
          act: "Review",
          href: `/students/${p.id}`,
        });
      }
    }
    // Pathways 6/12-month reports coming due within a month.
    if (p.status === "Active" || p.status === "Attention") {
      const due = nextPathwaysReportDue(p.startDate, p.programTrack);
      if (due && due.daysUntil <= 31) {
        out.push({
          key: alertKey("report", p.id, due.due, false),
          rank: 1,
          daysLeft: due.daysUntil,
          severity: "warning",
          txt: `${p.displayName} — ${due.label} due ${inDays(due.daysUntil)}`,
          sub: `Pathways · due ${shortDate(due.due)}`,
          act: "Review",
          href: `/students/${p.id}`,
        });
      }
    }
  }

  // Staff training / paperwork renewals (TB, CPR, harassment training) within 60 days or already
  // lapsed. The API only fills these for admins.
  for (const st of staff) {
    for (const a of st.trainingAlerts ?? []) {
      const lapsed = a.daysUntil < 0;
      out.push({
        key: alertKey("training", a.itemId, a.expiryDate, lapsed),
        rank: 1,
        daysLeft: a.daysUntil,
        severity: lapsed ? "danger" : "warning",
        txt: lapsed ? `${st.fullName} — ${a.label} expired` : `${st.fullName} — ${a.label} renews ${inDays(a.daysUntil)}`,
        sub: `Staff onboarding · ${lapsed ? `lapsed ${longDate(a.expiryDate)}` : `due ${shortDate(a.expiryDate)}`}`,
        act: "Review",
        href: "/staff",
      });
    }
  }

  return out.sort((a, b) => a.rank - b.rank || a.daysLeft - b.daysLeft);
}

/**
 * Everything the Alerts box can show. Dated alerts come first and running totals last: a missing
 * intake form is worth one line, a lapsed authorization the top of the list. Open bug reports sit
 * above both. The box shows the first few; `alerts` holds them all, so nothing is cut off without
 * saying so.
 */
export function buildAlerts({ participants, staff, openBugReports, hidden }: {
  participants: ParticipantSummaryDto[];
  staff: StaffSummaryDto[];
  openBugReports: number;
  hidden: HiddenAlertDto[];
}): { alerts: DashboardAlert[]; dismissed: HiddenAlert[] } {
  const hiddenUntil = new Map(hidden.map((h) => [h.alertKey, h.hiddenUntil]));
  const dated = datedAlerts(participants, staff);
  const dismissed = dated.flatMap((a) => {
    const until = hiddenUntil.get(a.key);
    return until ? [{ ...a, hiddenUntil: until }] : [];
  });

  const totals: DashboardAlert[] = [];
  const total = (severity: DashboardAlert["severity"], txt: string, sub: string, act = "Review", href = "/students") =>
    totals.push({ key: null, severity, txt, sub, act, href });

  const prospective = participants.filter((p) => p.status === "Prospective").length;
  if (prospective) total("info", `${prospective} prospective star${prospective === 1 ? "" : "s"} awaiting follow-up`, "Assign a coordinator", "Assign");

  const authPending = participants.filter((p) => p.status === "AuthPending").length;
  if (authPending) total("warning", `${stars(authPending)} awaiting authorization`, "Admin/instructor sign-off needed");

  // One row for all outstanding intake paperwork, not one per star. Every imported star starts
  // with this unset, so a row each would bury everything else on day one.
  const missingDocs = participants.filter((p) => p.hasDocAlerts).length;
  if (missingDocs) total("warning", `${stars(missingDocs)} missing intake documents`, "Confirm intake paperwork on each star's profile");

  const alerts: DashboardAlert[] = [...dated.filter((a) => !hiddenUntil.has(a.key)), ...totals];
  if (openBugReports > 0) {
    alerts.unshift({
      key: null,
      severity: "info",
      txt: `${openBugReports} open bug report${openBugReports === 1 ? "" : "s"}`,
      sub: "Problems people reported from inside the CRM",
      act: "Review",
      href: "/bug-reports",
    });
  }
  return { alerts, dismissed };
}
