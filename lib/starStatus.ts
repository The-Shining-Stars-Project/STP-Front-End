import type { ParticipantStatus } from "./types/api";

/**
 * Whether a star's POS / IPP dates should raise alerts. Nobody renews paperwork for someone who
 * has left or never joined, and staff were deleting former stars' dates just to stop the alerts
 * (client, Nov 2026). The dates themselves stay on the profile.
 */
export function raisesRenewalAlerts(status: ParticipantStatus): boolean {
  return status !== "Former" && status !== "NotInterested";
}
