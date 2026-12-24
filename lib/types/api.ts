// ── Shared ────────────────────────────────────────────────────────────────────

export type Guid = string;

// ── Enums (mirror backend) ────────────────────────────────────────────────────

export type ParticipantStatus = "Active" | "Prospective" | "Attention" | "Former" | "AuthPending" | "Inquiry" | "NotInterested";
export type StaffRole = "Teacher" | "TeacherAssistant" | "Coordinator" | "TechnologySystemsCoordinator" | "Admin";
/** Rescheduled / NotScheduled count as marked but are left out of attendance rates; management-only to set. */
export type AttendanceStatus = "Present" | "Absent" | "Unmarked" | "Rescheduled" | "NotScheduled";
export type TaskStatus = "Upcoming" | "InProgress" | "Done" | "Overdue" | "Blocked" | "Draft";
/** How an event or task repeats. "None" = a one-off. */
export type RepeatFrequency = "None" | "Daily" | "Weekly" | "Monthly" | "Yearly";
/** Monthly only: the same date, the same nth weekday ("3rd Sunday") or the last of that weekday. */
export type RepeatMonthlyOn = "DayOfMonth" | "NthWeekday" | "LastWeekday";
/** Which part of a repeating event an edit or delete covers. */
export type EventEditScope = "all" | "this" | "following";
/** Job title a task is meant for (not the login role). Teaching staff only — no Admin. */
export type TaskRole = "Coordinator" | "SeniorTeachingArtist" | "TeachingArtist" | "AssistantTeachingArtist";
export type TaskPriority = "High" | "Medium" | "Low";
export type ScriptType = "Musical" | "Play" | "Scene" | "Skit";
export type ScriptStatus = "Active" | "Draft" | "Archived";
export type ProjectType = "Production" | "Staff" | "Admin" | "Event";
export type AlertSeverity = "Danger" | "Warning" | "Info";
export type UserRole = "Staff" | "Admin";
export type ProgressLevel = "Novice" | "Intermediate" | "Expert" | "NotApplicable" | "Vocational";
export type ProgramTrack = "PartTime" | "Pathways";
export type DataScore = "Refusal" | "FullPrompts" | "MinimalPrompts" | "Independent" | "NotApplicable";
export type GoalBankKind = "Strength" | "AreaForImprovement" | "NewGoal";
export type GameSource = "TSSP" | "Suggested";
export type GameCategory =
  | "Warmup" | "Circle" | "Movement" | "Name"
  | "Icebreaker" | "Theater" | "Reset" | "SuggestedAddition";
/** Flags enum serialized as a name or comma-separated list, e.g. "All" or "Novice, Intermediate". */
export type GameTier = string;

// ── Auth ──────────────────────────────────────────────────────────────────────

export interface LoginDto {
  email: string;
  password: string;
}

export interface RegisterUserDto {
  email: string;
  fullName: string;
  password: string;
  role: UserRole;
  staffMemberId?: Guid;
}

export interface UserDto {
  id: Guid;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  staffMemberId: Guid | null;
  /** The linked staff record's role; null when not linked. Teachers read + notes, Coordinators manage. */
  staffRole: StaffRole | null;
  /**
   * Whether this account has a confirmed second factor. Not a secret — the admin user
   * list needs it to show who is still unenrolled, and the account page uses it to
   * decide between "enroll" and "manage".
   */
  mfaEnabled: boolean;
}

export interface UpdateUserDto {
  fullName?: string;
  /** New sign-in address; 409 if another account owns it. */
  email?: string;
  role?: UserRole;
  isActive?: boolean;
  staffMemberId?: Guid;
  /** True removes the staff link (omitting staffMemberId alone means "unchanged"). */
  clearStaffMember?: boolean;
}

export interface UpdateIntakeNotesDto {
  intakeNotes?: string;
}

export interface ResetPasswordDto {
  newPassword: string;
}

export interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
}

export interface AuthResultDto {
  token: string;
  expiresAt: string;
  user: UserDto;
}

// ── Multi-factor authentication ───────────────────────────────────────────────

/**
 * What POST /api/auth/login returns. `auth` is null exactly when `mfaRequired` is true,
 * in which case the backend has set only a short-lived challenge cookie and the caller
 * owes a code to POST /api/auth/login/mfa.
 *
 * The JWT moved from `.token` to `.auth.token` when the second factor landed — nothing
 * in this app reads it (it lives in an httpOnly cookie), but the shape changed.
 */
export interface LoginResponseDto {
  mfaRequired: boolean;
  auth: AuthResultDto | null;
}

/** A 6-digit TOTP code or a recovery code; the backend tells them apart by shape. */
export interface MfaVerifyDto {
  code: string;
}

export interface MfaSetupResultDto {
  /** Base32, for typing into an authenticator app by hand. */
  secret: string;
  /** otpauth:// URI — what the QR code encodes, and a deep link on mobile. */
  otpAuthUri: string;
}

export interface MfaEnableDto {
  code: string;
}

/** Returned exactly once, at enrollment or regeneration. Nothing retrieves them again. */
export interface MfaEnableResultDto {
  recoveryCodes: string[];
}

export interface MfaDisableDto {
  currentPassword: string;
  code: string;
}

/** Body for an admin MFA reset. currentPassword is required only when targeting yourself. */
export interface AdminResetMfaDto {
  currentPassword?: string;
}

export interface MfaStatusDto {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
}

// ── Productions & events (attendance tracked separately from classes) ─────────

export type EventCategory = "Production" | "Event";

/**
 * Serialized from the SessionStatus enum, so capitalized — unlike the class attendance DTOs,
 * which hand-map to lowercase strings with an extra "in-progress" state the enum has no
 * concept of.
 */
export type EventStatus = "Open" | "Submitted";

export interface EventSiteDto {
  id: Guid;
  name: string;
}

export interface EventSessionSummaryDto {
  id: Guid;
  title: string;
  category: EventCategory;
  /** yyyy-MM-dd */
  date: string;
  venue: string | null;
  timeRange: string | null;
  hoursLogged: number | null;
  status: EventStatus;
  sites: EventSiteDto[];
  /** Counts describe what the caller may see, not necessarily the whole register. */
  totalCount: number;
  markedCount: number;
  presentCount: number;
}

export interface EventRosterEntryDto {
  recordId: Guid;
  participantId: Guid;
  participantName: string;
  participantInitials: string;
  programName: string;
  programSlug: string;
  siteId: Guid | null;
  siteName: string | null;
  status: AttendanceStatus;
  canMark: boolean;
  /** Oldest first. */
  notes: AttendanceNoteDto[];
}

export interface EventRosterDto {
  event: EventSessionSummaryDto;
  entries: EventRosterEntryDto[];
}

export interface EventCandidateDto {
  participantId: Guid;
  fullName: string;
  /** What to show on screen: "JJ (Jordan Rivera)", preferred name first. */
  displayName: string;
  initials: string;
  programName: string;
  programSlug: string;
  alreadyAdded: boolean;
}

export interface CreateEventSessionDto {
  title: string;
  category: EventCategory;
  date: string;
  venue?: string | null;
  timeRange?: string | null;
  siteIds: Guid[];
}

export interface AddEventParticipantsDto {
  participantIds: Guid[];
  siteId?: Guid | null;
}

export interface UpdateEventRecordDto {
  status: AttendanceStatus;
  siteId?: Guid | null;
}

// ── Programs ──────────────────────────────────────────────────────────────────

export interface ProgramSummaryDto {
  id: Guid;
  name: string;
  slug: string;
  colorHex: string;
  sessionSchedule: string | null;
  defaultLocation: string | null;
  /** Flags enum serialized as comma-separated names, e.g. "Monday, Wednesday, Friday" or "None". */
  meetingDays: string;
  /** Which weekly-data framework this program's stars use. */
  track: ProgramTrack;
  /** "HH:mm:ss" or null. */
  startTime: string | null;
  endTime: string | null;
  enrolledCount: number;
  attendancePct: number | null;
  nextSessionDate: string | null;
  nextSessionMeta: string | null;
  alertCount: number;
  /** Only after saving a program: how many stars' own class days no longer fit its days. */
  starsWithOldDays: number;
}

export interface ProgramDetailDto {
  id: Guid;
  name: string;
  slug: string;
  colorHex: string;
  sessionSchedule: string | null;
  defaultLocation: string | null;
  track: ProgramTrack;
  enrolledCount: number;
  attendancePct: number | null;
  participants: ParticipantSummaryDto[];
  upcomingEvents: CalendarEventDto[];
  staff: StaffSummaryDto[];
  alerts: ProgramAlertDto[];
}

export interface ProgramAlertDto {
  severity: AlertSeverity;
  message: string;
  participantId: Guid | null;
}

export interface CreateProgramDto {
  name: string;
  colorHex: string;
  sessionSchedule?: string;
  defaultLocation?: string;
  /** Comma-separated day names ("Monday, Wednesday, Friday") or "None". */
  meetingDays?: string;
  track?: ProgramTrack;
  /** "HH:mm:ss". */
  startTime?: string;
  endTime?: string;
}

export interface UpdateProgramDto {
  name: string;
  colorHex: string;
  sessionSchedule?: string;
  defaultLocation?: string;
  meetingDays: string;
  track?: ProgramTrack;
  startTime?: string;
  endTime?: string;
}

// ── Participants ──────────────────────────────────────────────────────────────

export interface ParticipantSummaryDto {
  id: Guid;
  fullName: string;
  /** What the star goes by in class, when it differs from the full name. */
  preferredName: string | null;
  /** What to show on screen: "JJ (Jordan Rivera)", preferred name first. */
  displayName: string;
  initials: string;
  status: ParticipantStatus;
  programId: Guid;
  programName: string;
  programSlug: string;
  programTrack: ProgramTrack;
  /** 0 when nothing is marked. Show `attendanceRatePct`. */
  attendancePct: number;
  /** Across every program they are in. Null = nothing marked yet, which is not 0%. */
  attendanceRatePct: number | null;
  startDate: string;
  hasDocAlerts: boolean;
  birthYear: number | null;
  serviceCoordinator: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  referralSource: string | null;
  tShirtSize: string | null;
  intakeNotes: string | null;
  /** yyyy-MM-dd, null when not set. */
  authorizationExpiry: string | null;
  /** yyyy-MM-dd, null when not set. */
  ippExpiry: string | null;
  /** yyyy-MM-dd, null when not set. */
  dateOfBirth: string | null;
  allergies: string | null;
  allergyAnaphylactic: boolean;
  areasOfConcern: string | null;
  serviceCoordinatorEmail: string | null;
  serviceCoordinatorPhone: string | null;
  contactInRemind: string | null;
  intakeDocsSubmitted: boolean;
  hasHighSchoolDiploma: boolean | null;
  /** Up to five free-text emergency contacts ("name – phone"), in the order entered. */
  emergencyContacts: string[];
  /** Self-Determination Program: null = not recorded, true/false = answered. */
  isSdpClient: boolean | null;
  sdpFmsName: string | null;
  sdpIndependentFacilitator: string | null;
  sdpIndependentFacilitatorEmail: string | null;
  /** yyyy-MM-dd, null when not set. Always the first of a month by policy. */
  sdpStartDate: string | null;
  secondaryProgramId: Guid | null;
  secondaryProgramName: string | null;
  secondaryProgramSlug: string | null;
  secondaryProgramTrack: ProgramTrack | null;
  /** One per program they are in, main program first. */
  programDays: StarProgramDaysDto[];
}

/** Which of a program's class days a star comes to. */
export interface StarProgramDaysDto {
  programId: Guid;
  /** "Monday, Wednesday", or "None" for every class day. Read it with `parseDays`. */
  days: string;
  /** The program has moved off one of these days since, so they are not used until someone picks again. */
  ignored: boolean;
}

export interface ParticipantDetailDto extends ParticipantSummaryDto {
  documents: DocumentRecordDto[];
  recentAttendance: AttendanceRecordDto[];
}

export interface ParticipantArtsProfileDto {
  participantId: Guid;
  ippSummary: string | null;
  currentLevel: string | null;
  tsspArtsGoal: string | null;
  hasProfile: boolean;
}

export interface UpsertArtsProfileDto {
  ippSummary?: string | null;
  currentLevel?: string | null;
  tsspArtsGoal?: string | null;
}

// ── Progress tracking (weekly data + month-end levels) ────────────────────────

export interface WeeklyDataEntryDto {
  id: Guid;
  participantId: Guid;
  subSkillId: Guid;
  sessionId: Guid | null;
  monthKey: string;
  weekNumber: number;
  weekDate: string;
  score: DataScore;
  recordedByStaffMemberId: Guid | null;
  /** The month-end snapshot for this skill, refreshed by the same save. */
  snapshot: MonthlyProgressSnapshotDto | null;
}

export interface MonthlyProgressSnapshotDto {
  id: Guid;
  participantId: Guid;
  subSkillId: Guid;
  subSkillName: string;
  sectionNumber: number;
  monthKey: string;
  level: ProgressLevel;
  suggestedLevel: ProgressLevel;
  summedScore: number;
  scoredWeekCount: number;
  isConfirmed: boolean;
  confirmedByStaffMemberId: Guid | null;
}

export interface GoalBankEntryDto {
  id: Guid;
  kind: GoalBankKind;
  sectionNumber: number;
  level: ProgressLevel;
  text: string;
  hasGrowingEdge: boolean;
}

export interface WeeklyNoteSelectionDto {
  id: Guid;
  participantId: Guid;
  monthKey: string;
  weekNumber: number;
  kind: GoalBankKind;
  goalBankEntryId: Guid | null;
  customText: string | null;
  displayText: string | null;
}

export interface UpsertNoteSelectionDto {
  weekNumber: number;
  kind: GoalBankKind;
  goalBankEntryId?: Guid | null;
  customText?: string | null;
}

export interface MonthlySummaryDto {
  participantId: Guid;
  monthKey: string;
  primaryLevel: ProgressLevel;
  progressNarrative: string | null;
  goalsCarryOver: boolean;
  nextMonthUpdate: string | null;
  hasSummary: boolean;
}

export interface UpsertMonthlySummaryDto {
  primaryLevel: ProgressLevel;
  progressNarrative?: string | null;
  goalsCarryOver: boolean;
  nextMonthUpdate?: string | null;
}

export interface StarMonthDto {
  participantId: Guid;
  monthKey: string;
  entries: WeeklyDataEntryDto[];
  snapshots: MonthlyProgressSnapshotDto[];
  noteSelections: WeeklyNoteSelectionDto[];
  monthlySummary: MonthlySummaryDto | null;
  /** Overall level for the month — every weekly score pooled across skills and averaged once. */
  suggestedPrimaryLevel: ProgressLevel;
  /** How many weekly scores fed that suggestion; 0 means there is nothing to suggest. */
  suggestedPrimaryScoredCount: number;
}

/** One Star behind a roll-up count, fetched on demand rather than inlined into every row. */
export interface CohortStarDto {
  participantId: Guid;
  fullName: string;
  /** What to show on screen: "JJ (Jordan Rivera)", preferred name first. */
  displayName: string;
  initials: string;
  programName: string;
}

export interface CohortRollUpRowDto {
  subSkillId: Guid;
  subSkillName: string;
  sectionNumber: number;
  /** Group rows by this, not sectionNumber: Part-time and Pathways both number sections 1–5. */
  objectiveAreaId: Guid;
  /** The framework the row's objective area belongs to. Rows arrive ordered by track, then area. */
  track: ProgramTrack;
  objectiveAreaName: string;
  objectiveAreaColorHex: string;
  noviceCount: number;
  intermediateCount: number;
  expertCount: number;
  /** Pathways only. Counted in scoredCount. */
  vocationalCount: number;
  notApplicableCount: number;
  scoredCount: number;
  mostCommonLevel: string;
}

export interface CohortRollUpDto {
  monthKey: string;
  programId: Guid | null;
  programName: string | null;
  /** Distinct stars with at least one real level this month, derived from weekly scores. */
  participantCount: number;
  /** How many (star, skill) levels a teacher has confirmed; the rest come straight from scores. */
  confirmedCount: number;
  rows: CohortRollUpRowDto[];
}

// ── Game backlog (To Develop) ─────────────────────────────────────────────────

export interface GameIdeaDto {
  id: Guid;
  name: string;
  statusNotes: string | null;
  sourceInspiration: string | null;
  targetCategory: GameCategory | null;
  teacherSuggested: boolean;
  teacherSuggestedId: Guid | null;
  teacherSuggestedName: string | null;
  promotedGameId: Guid | null;
}

export interface CreateGameIdeaDto {
  name: string;
  statusNotes?: string | null;
  sourceInspiration?: string | null;
  targetCategory?: GameCategory | null;
  teacherSuggested: boolean;
  teacherSuggestedId?: Guid | null;
}

export interface AgeModificationDto {
  id: Guid;
  gameName: string;
  groupAgeLevel: string;
  modification: string;
  teacherSuggested: boolean;
  teacherSuggestedId: Guid | null;
  teacherSuggestedName: string | null;
  gameId: Guid | null;
}

export interface CreateAgeModificationDto {
  gameName: string;
  groupAgeLevel: string;
  modification: string;
  teacherSuggested: boolean;
  teacherSuggestedId?: Guid | null;
  gameId?: Guid | null;
}
/** Full replace; a null gameId unlinks the modification from the library. */
export interface UpdateAgeModificationDto {
  gameName: string;
  groupAgeLevel: string;
  modification: string;
  gameId: Guid | null;
}

// ── Per-Star planning ─────────────────────────────────────────────────────────

export interface PerStarPlanDto {
  participantId: Guid;
  participantName: string;
  participantInitials: string;
  status: ParticipantStatus;
  programId: Guid;
  programName: string;
  programSlug: string;
  monthKey: string;
  planId: Guid | null;
  assignedStaffId: Guid | null;
  assignedStaffName: string | null;
  /**
   * Where assignedStaffId came from. The Roster decides it: "Roster" = this quarter's row;
   * "PreviousRoster" = carried over from the latest earlier quarter, because this one has no row
   * yet. Null when nobody is assigned.
   */
  assignedStaffSource: "Roster" | "PreviousRoster" | null;
  /** The roster term it came from, e.g. "Q3 2026". Null when assignedStaffSource is null. */
  assignedStaffSourceTerm: string | null;
  /** True when this row is shown under the star's SECOND program (programId/programName are that program). */
  isSecondaryEnrollment: boolean;
  /** Null until someone picks one: show "Not set", never a level. */
  primaryTier: ProgressLevel | null;
  priorityObjectiveAreaId: Guid | null;
  priorityObjectiveAreaName: string | null;
  prioritySubSkillId: Guid | null;
  prioritySubSkillName: string | null;
  monthlyGoal: string | null;
  howIllSupport: string | null;
  notes: string | null;
}

/** Assigned staff isn't here on purpose: it is set on the Roster only. */
export interface UpsertPerStarPlanDto {
  participantId: Guid;
  monthKey: string;
  /**
   * The program the row is shown under (one of the star's enrolments). The response is labelled
   * for this program and shows its Roster assignment. Omitted = primary if visible, else secondary.
   */
  programId?: Guid;
  /** Send what the row has, null included. Null also clears a tier. */
  primaryTier: ProgressLevel | null;
  priorityObjectiveAreaId?: Guid | null;
  prioritySubSkillId?: Guid | null;
  monthlyGoal?: string | null;
  howIllSupport?: string | null;
  notes?: string | null;
}

/** A grid's worth of score edits saved in one request; a null score clears the cell. */
export interface SaveWeeklyScoresDto {
  monthKey: string;
  weekDate?: string | null;
  changes: WeeklyScoreChangeDto[];
}

export interface WeeklyScoreChangeDto {
  participantId: Guid;
  subSkillId: Guid;
  weekNumber: number;
  score: DataScore | null;
}

export interface SaveWeeklyScoresResultDto {
  /** Surviving entries for every (star, skill) touched — a cleared cell is simply absent. */
  entries: WeeklyDataEntryDto[];
  snapshots: MonthlyProgressSnapshotDto[];
}

export interface RecordWeeklyScoreDto {
  participantId: Guid;
  subSkillId: Guid;
  monthKey: string;
  weekNumber: number;
  weekDate?: string | null;
  score: DataScore;
  sessionId?: Guid | null;
  recordedByStaffMemberId?: Guid | null;
}

export interface ConfirmMonthEndDto {
  subSkillId: Guid;
  level: ProgressLevel;
  confirmedByStaffMemberId?: Guid | null;
}

export interface WeeklyFocusSkillDto {
  programId: Guid;
  monthKey: string;
  weekNumber: number;
  subSkillId: Guid;
  subSkillName: string;
  sectionNumber: number;
}

export interface SetFocusSkillsDto {
  programId: Guid;
  monthKey: string;
  weekNumber: number;
  subSkillIds: Guid[];
}

export interface CreateParticipantDto {
  fullName: string;
  preferredName?: string;
  initials: string;
  programId: Guid;
  status?: ParticipantStatus;
  birthYear?: number;
  serviceCoordinator?: string;
  startDate?: string;
  guardianName?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  referralSource?: string;
  tShirtSize?: string;
  intakeNotes?: string;
  authorizationExpiry?: string;
  ippExpiry?: string;
  dateOfBirth?: string;
  allergies?: string;
  allergyAnaphylactic?: boolean;
  areasOfConcern?: string;
  serviceCoordinatorEmail?: string;
  serviceCoordinatorPhone?: string;
  contactInRemind?: string;
  intakeDocsSubmitted?: boolean;
  hasHighSchoolDiploma?: boolean;
  /** Up to five free-text emergency contacts. */
  emergencyContacts?: string[];
  isSdpClient?: boolean;
  sdpFmsName?: string;
  sdpIndependentFacilitator?: string;
  sdpIndependentFacilitatorEmail?: string;
  sdpStartDate?: string;
  secondaryProgramId?: Guid;
}

export interface UpdateParticipantDto {
  fullName?: string;
  /** Empty string clears it; omit to leave unchanged. */
  preferredName?: string;
  initials?: string;
  programId?: Guid;
  status?: ParticipantStatus;
  birthYear?: number;
  serviceCoordinator?: string;
  /** yyyy-MM-dd. Omit to leave unchanged. */
  startDate?: string;
  /** Replaces the list when present (empty clears); omit to leave unchanged. */
  emergencyContacts?: string[];
  isSdpClient?: boolean;
  sdpFmsName?: string;
  sdpIndependentFacilitator?: string;
  sdpIndependentFacilitatorEmail?: string;
  sdpStartDate?: string;
  clearSdpStartDate?: boolean;
  guardianName?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  referralSource?: string;
  tShirtSize?: string;
  intakeNotes?: string;
  authorizationExpiry?: string;
  /** True clears the stored expiry (null alone means "unchanged"). */
  clearAuthorizationExpiry?: boolean;
  ippExpiry?: string;
  clearIppExpiry?: boolean;
  dateOfBirth?: string;
  allergies?: string;
  allergyAnaphylactic?: boolean;
  areasOfConcern?: string;
  serviceCoordinatorEmail?: string;
  serviceCoordinatorPhone?: string;
  contactInRemind?: string;
  intakeDocsSubmitted?: boolean;
  hasHighSchoolDiploma?: boolean;
  secondaryProgramId?: Guid;
  /** True removes the secondary enrollment (null alone means "unchanged"). */
  clearSecondaryProgram?: boolean;
  /** Class days per program, from today on. Send only the ones that changed; "None" = every class day. */
  programDays?: { programId: Guid; days: string }[];
}

// ── Staff ─────────────────────────────────────────────────────────────────────

export interface StaffSummaryDto {
  id: Guid;
  fullName: string;
  initials: string;
  role: StaffRole;
  startDate: string;
  /** yyyy-MM-dd; non-null marks the member as former. */
  endDate: string | null;
  isFormer: boolean;
  tShirtSize: string | null;
  onboardingProgressPct: number;
  programNames: string[];
  programIds: Guid[];
  /** Training/paperwork expiring within 60 days or already expired. Admin-only (empty for others). */
  trainingAlerts: TrainingAlertDto[];
}

export interface TrainingAlertDto {
  itemId: Guid;
  label: string;
  expiryDate: string;
  /** Negative when already expired. */
  daysUntil: number;
}

export interface StaffDetailDto extends StaffSummaryDto {
  onboardingItems: OnboardingItemDto[];
}

export interface CreateStaffDto {
  fullName: string;
  initials: string;
  role: StaffRole;
  startDate?: string;
  programIds?: Guid[];
  tShirtSize?: string;
}

export interface ChecklistTemplateItemDto {
  /** Stable id of an existing template row; send it back so a relabelled item stays the same item. */
  id?: Guid | null;
  section: string;
  label: string;
  /** Renewal interval in months (TB 48, CPR 24, harassment 24); null for one-time items. */
  renewalMonths?: number | null;
}

export interface UpdateChecklistTemplateDto {
  items: ChecklistTemplateItemDto[];
}

export interface SetOnboardingItemDto {
  isCompleted: boolean;
  /** Due/renewal date for expiring items (CPR, TB, Mandated Reporter…). */
  expiryDate?: string;
  /** True clears the stored expiry (null alone means "unchanged"). */
  clearExpiry?: boolean;
  /** When the item was done; with a renewal interval the expiry is stamped from it. */
  completedDate?: string;
  /** Not required for this person (null = unchanged). */
  isNotApplicable?: boolean;
}

export interface UpdateStaffDto {
  fullName?: string;
  initials?: string;
  role?: StaffRole;
  /** yyyy-MM-dd */
  startDate?: string;
  programIds?: Guid[];
  endDate?: string;
  /** True clears the end date, restoring the member to active. */
  clearEndDate?: boolean;
  tShirtSize?: string;
}

// ── Attendance ────────────────────────────────────────────────────────────────

export interface AttendanceSessionDto {
  sessionId: Guid;
  programId: Guid;
  date: string;
  room: string | null;
  timeRange: string | null;
  records: AttendanceRecordDto[];
}

export interface AttendanceRecordDto {
  id: Guid;
  participantId: Guid;
  participantName: string;
  participantInitials: string;
  status: AttendanceStatus;
  group: string | null;
  notes: AttendanceNoteDto[];
}

export interface AttendanceNoteDto {
  id: Guid;
  content: string;
  noteType: "observation" | "concern";
  /** Event notes only: class notes don't record who wrote them yet. */
  authorName?: string;
}

export interface UpdateAttendanceDto {
  status: AttendanceStatus;
}

export interface AttendanceRosterEntryDto {
  recordId: Guid;
  participantId: Guid;
  fullName: string;
  /** What to show on screen: "JJ (Jordan Rivera)", preferred name first. */
  displayName: string;
  initials: string;
  programId: Guid;
  programSlug: string;
  programName: string;
  status: AttendanceStatus;
  /** Class was on, but not on one of this star's days. While Not scheduled they are left out of the counts. */
  offDay: boolean;
  /** Teachers may use Not scheduled here: not one of the star's days, or a closed day. */
  mayMarkNotScheduled: boolean;
  notes: AttendanceNoteDto[];
}

export interface CreateAttendanceNoteDto {
  content: string;
  noteType: "observation" | "concern";
}

/** A session card on the attendance landing page (scoped to the current user's programs). */
export interface ScheduledSessionDto {
  sessionId: Guid | null;
  programId: Guid;
  programSlug: string;
  programName: string;
  colorHex: string;
  date: string;
  timeRange: string | null;
  room: string | null;
  status: "not-started" | "in-progress" | "submitted";
  markedCount: number;
  totalCount: number;
  isAdHoc: boolean;
  /** Why there is no class that day. Null = class as usual. */
  closedReason: string | null;
}

/** A single session's roster plus meta — the working view for taking attendance. */
export interface SessionRosterDto {
  sessionId: Guid;
  programId: Guid;
  programSlug: string;
  programTrack: ProgramTrack;
  programName: string;
  colorHex: string;
  date: string;
  timeRange: string | null;
  room: string | null;
  status: "open" | "submitted";
  submittedAt: string | null;
  /** Total hours the session ran — recorded for Pathways reporting. */
  hoursLogged: number | null;
  /** Why there is no class that day. Null = class as usual. */
  closedReason: string | null;
  entries: AttendanceRosterEntryDto[];
}

export interface SetSessionHoursDto {
  hours: number | null;
}

// ── Closed days ───────────────────────────────────────────────────────────────

/** Dates with no class, for one program or all of them. */
export interface ClosedDayDto {
  id: Guid;
  /** yyyy-MM-dd, the first closed day. */
  startDate: string;
  /** yyyy-MM-dd, the last closed day (included). */
  endDate: string;
  /** Null = every program. */
  programId: Guid | null;
  programName: string | null;
  reason: string;
}

export interface SaveClosedDayDto {
  startDate: string;
  endDate: string;
  programId: Guid | null;
  reason: string;
}

export interface ClosedDaySavedDto {
  closedDay: ClosedDayDto;
  /** Classes on those days that already have Present or Absent marks. The marks stay and still count. */
  classesHeld: { programId: Guid; programName: string; date: string }[];
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export interface DashboardDto {
  participants: ParticipantSummaryDto[];
  todayRoster: AttendanceRosterEntryDto[];
  projects: ProjectDto[];
  staff: StaffSummaryDto[];
  programs: ProgramSummaryDto[];
  events: CalendarEventDto[];
  /** Alerts this person dismissed and that are still hidden. */
  hiddenAlerts: HiddenAlertDto[];
}

export interface HiddenAlertDto {
  alertKey: string;
  /** yyyy-MM-dd, the last day it stays hidden. */
  hiddenUntil: string;
}

// ── Reports ───────────────────────────────────────────────────────────────────

/** Attendance covers `from` to `to` (both included; null = no limit). Stars, staff and tasks are as of now. */
export interface ReportsDto {
  from: string | null;
  to: string | null;
  /** The first class the CRM has attendance for, whatever the range. */
  firstClassOn: string | null;
  totals: ReportTotalsDto;
  programs: ProgramReportDto[];
  staffOnboarding: StaffOnboardingReportDto[];
  attendance: AttendanceSummaryDto;
  starAttendance: StarAttendanceReportDto[];
  locations: LocationReportDto[];
  events: EventReportDto[];
  /** Registers opened before today where nobody was marked. Not counted as classes. */
  blankRegisters: { programId: Guid; programName: string; date: string }[];
}

/**
 * One star's marks in one program's classes. A star in two programs has two rows, so key rows by
 * star AND program. Show a dash, not 0%, when `present + absent` is 0.
 */
export interface StarAttendanceReportDto {
  participantId: Guid;
  programId: Guid;
  /** The full name, for the CSV. */
  name: string;
  /** What to show on screen: "JJ (Jordan Rivera)", preferred name first. */
  displayName: string;
  programName: string;
  programSlug: string;
  programColorHex: string;
  status: ParticipantStatus;
  present: number;
  absent: number;
  /** Marked, but left out of the rate. */
  rescheduled: number;
  /** Also left out of the rate. Includes class days that aren't this star's days. */
  notScheduled: number;
  /** Classes before today where others were marked and this star wasn't. */
  unmarked: number;
  /** From the Roster. More than one when the star moved during the range. */
  locations: string[];
  presentRatePct: number;
}

export interface LocationReportDto {
  programId: Guid;
  programName: string;
  programColorHex: string;
  location: string;
  /** False for the "No location on the Roster" line. */
  hasLocation: boolean;
  stars: number;
  present: number;
  absent: number;
  presentRatePct: number;
}

/** A production or event. Never added to class attendance. */
export interface EventReportDto {
  id: Guid;
  title: string;
  category: EventCategory;
  date: string;
  venue: string | null;
  locations: string[];
  present: number;
  absent: number;
}

export interface AbsenceReportDto {
  participantId: Guid;
  name: string;
  displayName: string;
  status: ParticipantStatus;
  programId: Guid;
  programName: string;
  programColorHex: string;
  date: string;
  location: string;
  notes: string[];
}

// One star's report (annual, 6-month, leaving, audit). Admin-only.

export interface StarReportDto {
  participantId: Guid;
  /** The full name leads here: a report is a record. */
  name: string;
  preferredName: string | null;
  displayName: string;
  status: ParticipantStatus;
  startDate: string;
  dateOfBirth: string | null;
  /** The last class or event they were present at, whatever the range. */
  lastPresentOn: string | null;
  from: string | null;
  to: string | null;
  madeOn: string;
  programs: StarReportProgramDto[];
  events: StarReportEventDto[];
  skills: StarReportSkillDto[];
  months: StarReportMonthDto[];
  ippSummary: string | null;
  currentLevel: string | null;
  artsGoal: string | null;
}

export interface StarReportProgramDto {
  programId: Guid;
  programName: string;
  programColorHex: string;
  enrolledNow: boolean;
  present: number;
  absent: number;
  rescheduled: number;
  notScheduled: number;
  unmarked: number;
  presentRatePct: number;
  /** Null when no class they were at has hours logged. */
  hoursPresent: number | null;
  presentWithoutHours: number;
  /** The first class this program has attendance for, whatever the range and whoever was in it. */
  firstClassOn: string | null;
  placements: { term: string; teacher: string | null; group: string | null; location: string; fromTerm: string | null }[];
  classes: {
    date: string;
    timeRange: string | null;
    hours: number | null;
    location: string;
    status: AttendanceStatus;
    notes: string[];
  }[];
}

export interface StarReportEventDto {
  date: string;
  title: string;
  category: EventCategory;
  venue: string | null;
  location: string | null;
  status: AttendanceStatus;
  notes: string[];
}

export interface StarReportSkillDto {
  track: ProgramTrack;
  areaName: string;
  skillName: string;
  months: {
    monthKey: string;
    level: ProgressLevel;
    /** A teacher confirmed it. Otherwise it is worked out from the scores. */
    confirmed: boolean;
    scores: { weekNumber: number; score: DataScore }[];
  }[];
}

export interface StarReportMonthDto {
  monthKey: string;
  /** The teacher's month-end level. Null = none picked. The planning tier is left out: an old Novice may be a default. */
  level: ProgressLevel | null;
  monthlyGoal: string | null;
  howIllSupport: string | null;
  progressNarrative: string | null;
  nextMonthUpdate: string | null;
  notes: { weekNumber: number; kind: GoalBankKind; text: string }[];
}

export interface ReportTotalsDto {
  totalParticipants: number;
  activeParticipants: number;
  prospective: number;
  attention: number;
  former: number;
  authPending: number;
  inquiry: number;
  notInterested: number;
  /** Different stars present at least once in the range; a star in two programs counts once. */
  starsAttended: number;
  programs: number;
  staff: number;
  fullyOnboardedStaff: number;
  /** The same figure as attendance.presentRatePct. */
  avgAttendancePct: number;
  openTasks: number;
  overdueTasks: number;
}

export interface ProgramReportDto {
  id: Guid;
  slug: string;
  name: string;
  colorHex: string;
  /** Active stars today, by main program. */
  enrolled: number;
  /** From this program's own classes. Show a dash when `present + absent` is 0. */
  attendancePct: number;
  present: number;
  absent: number;
  /** Classes with someone marked present or absent. */
  sessions: number;
  starsAttended: number;
}

export interface StaffOnboardingReportDto {
  /** Staff record id — key rows by this; two staff can share a name. */
  id: Guid;
  name: string;
  pct: number;
}

export interface AttendanceSummaryDto {
  sessions: number;
  present: number;
  absent: number;
  unmarked: number;
  rescheduled: number;
  notScheduled: number;
  presentRatePct: number;
}

// ── Volunteers ────────────────────────────────────────────────────────────────

export interface VolunteerDto {
  id: Guid;
  fullName: string;
  initials: string;
  phone: string | null;
  email: string | null;
  programId: Guid;
  programName: string;
  programSlug: string;
  notes: string | null;
  isActive: boolean;
  startDate: string;
}

export interface CreateVolunteerDto {
  fullName: string;
  programId: Guid;
  phone?: string;
  email?: string;
  notes?: string;
  startDate?: string;
}

export interface UpdateVolunteerDto {
  fullName?: string;
  programId?: Guid;
  phone?: string;
  email?: string;
  notes?: string;
  isActive?: boolean;
}

// ── Projects & Tasks ──────────────────────────────────────────────────────────

export interface ProjectDto {
  id: Guid;
  title: string;
  type: ProjectType;
  status: string;
  scope: string | null;
  dueDate: string | null;
  tasks: ProjectTaskDto[];
}

export interface ProjectTaskDto {
  id: Guid;
  projectId: Guid;
  name: string;
  context: string | null;
  assignedToId: Guid | null;
  assignedToName: string | null;
  assignedToInitials: string | null;
  taskStatus: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  isOverdue: boolean;
  role: TaskRole | null;
  completedByUserId: Guid | null;
  /** "Former user" when the account has since been deleted. */
  completedByName: string | null;
  /** Org-local time, yyyy-MM-ddTHH:mm. */
  completedAt: string | null;
  /** Reconstructed from the audit log for tasks finished before tracking began. */
  completionEstimated: boolean;
  repeatFrequency: RepeatFrequency;
  repeatInterval: number;
  repeatWeekdays: number[];
  repeatMonthlyOn: RepeatMonthlyOn;
  repeatUntil: string | null;
}
export interface TaskCompletionReportDto {
  /** yyyy-MM-dd, both included; null = no limit. */
  from: string | null;
  to: string | null;
  people: TaskCompletionPersonDto[];
  items: TaskCompletionItemDto[];
}
export interface TaskCompletionPersonDto {
  userId: Guid;
  name: string;
  total: number;
  estimated: number;
  /** Count per TaskRole name, plus "None" for tasks without a role. */
  byRole: Partial<Record<TaskRole | "None", number>>;
}
export interface TaskCompletionItemDto {
  taskId: Guid;
  taskName: string;
  projectTitle: string;
  role: TaskRole | null;
  userId: Guid;
  name: string;
  completedAt: string;
  estimated: boolean;
}

export interface CreateProjectDto {
  title: string;
  type: ProjectType;
  status?: string;
  scope?: string;
  dueDate?: string;
}

export interface CreateTaskDto {
  projectId: Guid;
  name: string;
  context?: string;
  assignedToId?: Guid;
  priority?: TaskPriority;
  dueDate?: string;
  /** Starting status: only "Upcoming" (default), "InProgress", "Blocked" or "Draft" are accepted. */
  status?: TaskStatus;
  role?: TaskRole;
  /** A repeating task needs a dueDate. */
  repeatFrequency?: RepeatFrequency;
  repeatInterval?: number;
  repeatWeekdays?: number[];
  repeatMonthlyOn?: RepeatMonthlyOn;
  repeatUntil?: string;
}

export interface UpdateTaskDto {
  name?: string;
  context?: string;
  assignedToId?: Guid | null;
  taskStatus?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  /** Omitted/null fields are left alone server-side, so clearing needs these flags. */
  clearAssignee?: boolean;
  clearDueDate?: boolean;
  role?: TaskRole;
  clearRole?: boolean;
  /** Sent = the whole new rule ("None" stops repeating); omitted = leave the rule alone. */
  repeatFrequency?: RepeatFrequency;
  repeatInterval?: number;
  repeatWeekdays?: number[];
  repeatMonthlyOn?: RepeatMonthlyOn;
  repeatUntil?: string;
}
export interface UpdateProjectDto {
  title?: string;
  type?: ProjectType;
  status?: string;
  scope?: string;
  dueDate?: string;
  clearDueDate?: boolean;
}

// ── Scripts ───────────────────────────────────────────────────────────────────

export interface ScriptDto {
  id: Guid;
  title: string;
  subtitle: string | null;
  type: ScriptType;
  status: ScriptStatus;
  isOriginal: boolean;
  isAdapted: boolean;
  castMin: number | null;
  castMax: number | null;
  duration: string | null;
  lastUsed: string | null;
  programNames: string[];
  /** Whether a PDF is attached. The bytes come from GET /api/scripts/{id}/pdf, never inline. */
  hasPdf: boolean;
  pdfFileName: string | null;
  pdfSizeBytes: number | null;
  /** Upload instant, UTC with no designator — read it with parseApiTimestamp. */
  pdfUploadedAt: string | null;
}

export interface CreateScriptDto {
  title: string;
  subtitle?: string;
  type: ScriptType;
  status?: ScriptStatus;
  isOriginal?: boolean;
  isAdapted?: boolean;
  castMin?: number;
  castMax?: number;
  duration?: string;
  programIds?: Guid[];
}

export interface UpdateScriptDto {
  title?: string;
  subtitle?: string;
  type?: ScriptType;
  status?: ScriptStatus;
  programIds?: Guid[];
}

// ── Calendar ──────────────────────────────────────────────────────────────────

export interface CalendarEventDto {
  id: Guid;
  title: string;
  location: string | null;
  /** Free-text details; URLs render as links. */
  meta: string | null;
  date: string;
  timeRange: string | null;
  programId: Guid | null;
  programName: string | null;
  isUpcoming: boolean;
  /** The sites this event is for — empty means org-wide. */
  siteIds: Guid[];
  siteNames: string[];
  /** A repeating event comes back once per occurrence: `date` is the occurrence, `id` the series. */
  repeatFrequency: RepeatFrequency;
  repeatInterval: number;
  /** 0 = Sunday … 6 = Saturday; empty = the start's weekday (Weekly only). */
  repeatWeekdays: number[];
  repeatMonthlyOn: RepeatMonthlyOn;
  repeatUntil: string | null;
  /** The series' first occurrence (= date for one-off events). */
  seriesStart: string;
}

export interface CreateCalendarEventDto {
  title: string;
  date: string;
  programId?: Guid;
  location?: string;
  meta?: string;
  timeRange?: string;
  siteIds?: Guid[];
  repeatFrequency?: RepeatFrequency;
  repeatInterval?: number;
  repeatWeekdays?: number[];
  repeatMonthlyOn?: RepeatMonthlyOn;
  /** yyyy-MM-dd, inclusive. */
  repeatUntil?: string;
}

/** Full replacement of an event's fields. */
export type UpdateCalendarEventDto = CreateCalendarEventDto;

// ── Year Calendar (annual themes + key arts dates) ────────────────────────────

export type ThemeArc = "FoundationalReset" | "SpringShow" | "Nutcracker";

export interface CalendarThemeDto {
  month: number;
  themeTitle: string;
  themeSubtitle: string | null;
  keyArtsDatesText: string | null;
  featuredGamesText: string | null;
  alternativeOptionsText: string | null;
  productionPhase: string | null;
  programmingNotes: string | null;
  legendArc: ThemeArc | null;
}

export interface KeyArtsDateDto {
  id: Guid;
  month: number;
  sortOrder: number;
  dateText: string;
  observance: string;
  observanceType: string | null;
  programmingTieIn: string | null;
}
/** A key arts date placed in a specific year; start/end are yyyy-MM-dd or null when the text couldn't be read. */
export interface ResolvedKeyArtsDateDto extends KeyArtsDateDto {
  start: string | null;
  end: string | null;
  /** Covers the whole month or more: banner material, not a day chip. */
  isMonthLong: boolean;
}

export interface UpsertCalendarThemeDto {
  month: number;
  themeTitle: string;
  themeSubtitle?: string | null;
  keyArtsDatesText?: string | null;
  featuredGamesText?: string | null;
  alternativeOptionsText?: string | null;
  productionPhase?: string | null;
  programmingNotes?: string | null;
  legendArc?: ThemeArc | null;
}

export interface YearCalendarDto {
  themes: CalendarThemeDto[];
  keyArtsDates: KeyArtsDateDto[];
}

// ── Taxonomy (shared skill framework) ─────────────────────────────────────────

export interface SubSkillDto {
  id: Guid;
  objectiveAreaId: Guid;
  name: string;
  slug: string;
  sectionNumber: number;
  sortOrder: number;
  isActive: boolean;
  objectiveAreaName: string | null;
  objectiveAreaColorHex: string | null;
}

export interface ObjectiveAreaDto {
  id: Guid;
  name: string;
  slug: string;
  colorHex: string;
  sortOrder: number;
  /** Which progress framework the area belongs to. */
  track: ProgramTrack;
  annualGoal: string | null;
  sixMonthBenchmark: string | null;
  subSkills: SubSkillDto[];
}

export interface SiteDto {
  id: Guid;
  name: string;
  slug: string;
  sortOrder: number;
  /** Retired sites leave every dropdown but stay on historical rosters and events. */
  isActive: boolean;
}

export interface CreateSiteDto {
  name: string;
}

export interface UpdateSiteDto {
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface StarGroupDto {
  id: Guid;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface ReferenceListsDto {
  objectiveAreas: ObjectiveAreaDto[];
  subSkills: SubSkillDto[];
  progressLevels: ProgressLevel[];
  sites: SiteDto[];
  starGroups: StarGroupDto[];
}

// ── Games Library ─────────────────────────────────────────────────────────────

export interface GameSubGoalDto {
  subSkillId: Guid;
  subSkillName: string;
  sectionNumber: number;
  objectiveAreaColorHex: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export interface GameSummaryDto {
  id: Guid;
  name: string;
  source: GameSource;
  category: GameCategory;
  categoryLabel: string | null;
  tiers: GameTier;
  primaryObjectiveAreaId: Guid;
  primaryObjectiveAreaName: string;
  primaryObjectiveAreaColorHex: string;
  whenToUse: string | null;
  location: string | null;
  programId: Guid | null;
  programName: string | null;
  subGoals: GameSubGoalDto[];
}

export interface GameDetailDto extends GameSummaryDto {
  description: string | null;
  bestForVariations: string | null;
  /** Modifications logged against this game, newest first. */
  modifications: AgeModificationDto[];
}

export interface GameFilter {
  tier?: "Novice" | "Intermediate" | "Expert";
  objectiveAreaId?: Guid;
  subSkillId?: Guid;
  category?: GameCategory;
  q?: string;
  programId?: Guid;
}

export interface CreateGameSubGoalDto {
  subSkillId: Guid;
  isPrimary: boolean;
}

export interface CreateGameDto {
  name: string;
  source: GameSource;
  category: GameCategory;
  categoryLabel?: string | null;
  /** "All" or a comma-separated list, e.g. "Novice, Intermediate". */
  tiers: GameTier;
  primaryObjectiveAreaId: Guid;
  description?: string | null;
  bestForVariations?: string | null;
  whenToUse?: string | null;
  location?: string | null;
  programId?: Guid | null;
  subGoals: CreateGameSubGoalDto[];
}

export type UpdateGameDto = CreateGameDto;

// ── Roster & Assignments ──────────────────────────────────────────────────────

export interface RosterEntryDto {
  participantId: Guid;
  participantName: string;
  participantInitials: string;
  status: ParticipantStatus;
  programId: Guid;
  programName: string;
  programSlug: string;
  assignmentId: Guid | null;
  siteId: Guid | null;
  siteName: string | null;
  /** Every site the Star attends this term, primary first. */
  siteIds: Guid[];
  siteNames: string[];
  /** True when this row is the Star's secondary enrolment ("also enrolled in"). */
  isSecondaryEnrollment: boolean;
  starGroupId: Guid | null;
  starGroupName: string | null;
  assignedStaffId: Guid | null;
  assignedStaffName: string | null;
  /** Only while nothing is set for this quarter: who the star keeps from their latest earlier one. */
  carriedOverStaffId: Guid | null;
  carriedOverStaffName: string | null;
  /** The quarter they come from, as in "Q3 2026". */
  carriedOverTerm: string | null;
  countedInRatio: boolean;
  notes: string | null;
  quarter: number;
  year: number;
}

export interface UpsertRosterAssignmentDto {
  participantId: Guid;
  /** Which enrolment to place. Omitted = the Star's primary program. */
  programId?: Guid;
  quarter: number;
  year: number;
  /** Single-site form, still accepted; ignored when siteIds is given. */
  siteId?: Guid | null;
  /** Every site the Star attends this term, primary first. Empty clears them. */
  siteIds?: Guid[];
  starGroupId?: Guid | null;
  /** Null on a quarter's first save keeps the carried-over teacher, unless `unassign` is true. */
  assignedStaffId?: Guid | null;
  /** True when this edit picked "Unassigned". */
  unassign?: boolean;
  countedInRatio: boolean;
  notes?: string | null;
}

/** POST /api/roster/copy-forward — fill a term from each enrolment's most recent earlier term. */
export interface CopyRosterForwardDto {
  year: number;
  quarter: number;
}

export interface CopyRosterForwardResultDto {
  /** Assignments created in the target term (enrolments that already had one are left alone). */
  copied: number;
}

// ── Documents & Onboarding ────────────────────────────────────────────────────

export interface DocumentRecordDto {
  id: Guid;
  documentType: string;
  expiryDate: string | null;
  isComplete: boolean;
  /** The attached scan, described but never embedded — bytes come from .../documents/{id}/file. */
  hasFile: boolean;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  uploadedAt: string | null;
}

/** Outcome of checking (and optionally committing) a Stars spreadsheet — one shape for both. */
export interface ParticipantImportReportDto {
  fileName: string;
  sourceHash: string;
  rowCount: number;
  readyCount: number;
  problemCount: number;
  fileProblems: string[];
  committed: boolean;
  createdCount: number;
  rows: ParticipantImportRowDto[];
}

export interface ParticipantImportRowDto {
  /** 1-based spreadsheet line, matching what the reviewer sees in Excel. */
  line: number;
  name: string;
  program: string;
  status: "ready" | "error" | "created";
  messages: string[];
  participantId: Guid | null;
}

export interface CreateDocumentRecordDto {
  documentType: string;
  expiryDate?: string;
  isComplete?: boolean;
}

export interface UpdateDocumentRecordDto {
  documentType?: string;
  expiryDate?: string;
  /** True clears the stored expiry (omitting expiryDate alone means "unchanged"). */
  clearExpiry?: boolean;
  isComplete?: boolean;
}

export interface OnboardingItemDto {
  id: Guid;
  section: string;
  label: string;
  isCompleted: boolean;
  completedDate: string | null;
  expiryDate: string | null;
  renewalMonths: number | null;
  isNotApplicable: boolean;
  /** The paperwork behind the item — bytes come from /api/staff/{id}/onboarding/{itemId}/file. */
  hasFile: boolean;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  uploadedAt: string | null;
}

// ── Audit log ─────────────────────────────────────────────────────────────────

/**
 * One row of GET /api/audit. Read-only: the table is append-only and the API exposes
 * no PUT or DELETE, so nothing here has an update counterpart.
 */
export interface AuditEventDto {
  id: Guid;
  /**
   * The instant the event happened, recorded as UTC. It arrives WITHOUT a trailing "Z"
   * — the value round-trips through SQL Server as a kind-less DateTime — so passing it
   * straight to `new Date()` reads it as local time and shifts it by the viewer's offset.
   * Use `parseApiTimestamp` from lib/format.
   */
  occurredAt: string;
  /** Null when no account matched the actor, e.g. a failed sign-in against an unknown address. */
  userId: Guid | null;
  userEmail: string;
  userRole: string | null;
  /** Dotted key, e.g. "auth.login", "participant.update". */
  action: string;
  entityType: string | null;
  entityId: Guid | null;
  summary: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  succeeded: boolean;
  /** Free-form JSON detail — a failure reason, a status code, an export's row count. */
  metadata: string | null;
}

/**
 * Filters for GET /api/audit. All optional, combined with AND by the backend, with two
 * matching rules that are easy to get wrong from the UI side:
 *   - `action` is a PREFIX match ("auth" pulls auth.login, auth.mfa.verify, …)
 *   - `userEmail` and `entityType` are EXACT (email is normalized to lower-case first)
 */
export interface AuditQueryParams {
  /** ISO instant. Not a calendar date — see the conversion helpers in the audit page. */
  from?: string;
  to?: string;
  userId?: Guid;
  userEmail?: string;
  action?: string;
  entityType?: string;
  succeeded?: boolean;
  /** 1-based. Omitting both paging fields still yields page 1 at size 50, never the whole table. */
  page?: number;
  /** Clamped to 1..200 server-side. */
  pageSize?: number;
}

/** The body rows plus the pre-paging total the endpoint returns in X-Total-Count. */
export interface AuditPageDto {
  rows: AuditEventDto[];
  total: number;
}

/**
 * The export kinds POST /api/audit/export accepts. This is a closed vocabulary —
 * ExportAuditValidation.AllowedKinds rejects anything else with a 400 rather than
 * letting callers invent log entries — so a new export site needs a backend change
 * before it can be reported here.
 */
export type AuditExportKind =
  | "reports-summary"
  | "star-attendance"
  | "participant-roster"
  | "stars-detail"
  | "staff-onboarding"
  | "task-completions"
  | "absences"
  | "locations"
  | "star-report";

/** What the client reports after building a CSV in the browser. */
export interface RecordExportDto {
  exportKind: AuditExportKind;
  rowCount: number;
  fileName?: string;
  /** Short free-text description of what was in scope (filters applied, selection size). */
  scope?: string;
}

// ── Bug reports ───────────────────────────────────────────────────────────────

/** One failed request the reporter's browser saw. Method, path and status; never a query string. */
export interface BugReportErrorDto {
  /** ISO instant, by the reporter's own clock. */
  at: string;
  what: string;
}

export interface CreateBugReportDto {
  description: string;
  subject?: string;
  pagePath?: string;
  screenSize?: string;
  recentErrors?: BugReportErrorDto[];
}

export interface BugReportCreatedDto {
  id: Guid;
}

/** Admin-only. */
export interface BugReportDto {
  id: Guid;
  createdAt: string;
  reporterName: string;
  reporterEmail: string;
  /** What that login could see when the report was sent, in words. */
  reporterAccess: string;
  description: string;
  subject: string | null;
  /** Always a path on this site, so it is safe to link to. */
  pagePath: string | null;
  userAgent: string | null;
  screenSize: string | null;
  recentErrors: BugReportErrorDto[];
  hasScreenshot: boolean;
  adminNote: string | null;
  /** Null while the report is open. */
  fixedAt: string | null;
  fixedByName: string | null;
}

/** An absent field is left alone; an empty note clears it. */
export interface UpdateBugReportDto {
  adminNote?: string;
  /** true closes the report; false reopens it. */
  isFixed?: boolean;
  /** Needed to close a report that has a screenshot: closing deletes it. 409 without it. */
  deleteScreenshot?: boolean;
}

export interface BugReportCountDto {
  open: number;
}
