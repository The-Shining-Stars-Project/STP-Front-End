import { api } from "./client";
import type { ClosedDayDto, ClosedDaySavedDto, SaveClosedDayDto } from "../types/api";

export const closedDaysApi = {
  /** Every closure touching `from` to `to` (yyyy-MM-dd, both included). */
  getBetween: (from: string, to: string) => api.get<ClosedDayDto[]>(`/api/closed-days?from=${from}&to=${to}`),
  create: (dto: SaveClosedDayDto) => api.post<ClosedDaySavedDto>("/api/closed-days", dto),
  update: (id: string, dto: SaveClosedDayDto) => api.put<ClosedDaySavedDto>(`/api/closed-days/${id}`, dto),
  remove: (id: string) => api.delete<void>(`/api/closed-days/${id}`),
};
