import { api } from "./client";
import type { HiddenAlertDto } from "../types/api";

/**
 * Dismissing dashboard alerts, for the signed-in person only. What is already hidden comes with
 * the dashboard. The key goes in the body: it holds a star's id and expiry date.
 */
export const alertsApi = {
  hide: (alertKey: string) => api.post<HiddenAlertDto>("/api/alerts/hide", { alertKey }),
  show: (alertKey: string) => api.post<void>("/api/alerts/show", { alertKey }),
};
