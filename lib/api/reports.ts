import { api } from "./client";
import { rangeQuery } from "../dateRange";
import type { AbsenceReportDto, ReportsDto, StarReportDto } from "../types/api";

/** Admin-only. Dates are yyyy-MM-dd and included; null = no limit on that side. */
export const reportsApi = {
  get:         (from: string | null, to: string | null) => api.get<ReportsDto>(`/api/reports${rangeQuery(from, to)}`),
  getAbsences: (from: string | null, to: string | null) => api.get<AbsenceReportDto[]>(`/api/reports/absences${rangeQuery(from, to)}`),
  getStar:     (participantId: string, from: string | null, to: string | null) =>
    api.get<StarReportDto>(`/api/reports/stars/${participantId}${rangeQuery(from, to)}`),
};
