import { api } from "./client";
import type {
  BugReportCountDto,
  BugReportCreatedDto,
  BugReportDto,
  CreateBugReportDto,
  UpdateBugReportDto,
} from "../types/api";

export const bugReportsApi = {
  // Anyone signed in. The screenshot goes separately, after the report, so a failed upload
  // never loses what the person typed. PNG or JPG, up to 10 MB, on their own report only.
  create: (dto: CreateBugReportDto) => api.post<BugReportCreatedDto>("/api/bug-reports", dto),
  uploadScreenshot: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return api.upload<void>(`/api/bug-reports/${id}/screenshot`, form);
  },

  // Admin only, like star documents: a screenshot can show a star's records.
  getAll:     ()                                    => api.get<BugReportDto[]>("/api/bug-reports"),
  openCount:  ()                                    => api.get<BugReportCountDto>("/api/bug-reports/open-count"),
  screenshot: (id: string)                          => api.file(`/api/bug-reports/${id}/screenshot`),
  update:     (id: string, dto: UpdateBugReportDto) => api.put<BugReportDto>(`/api/bug-reports/${id}`, dto),
};
