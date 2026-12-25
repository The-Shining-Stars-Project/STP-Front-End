@AGENTS.md

# Shining Stars CRM — Frontend

Frontend for the Shining Stars Project CRM: an internal tool for a performing-arts non-profit
serving youth across programs (MJC, Manteca PT, Pathways). **Live in production and used daily.**
`PRODUCT.md` describes the users, tone, and design principles.

The API lives in a separate repo, `STP-BackEnd` (usually cloned next to this one). It has its
own `CLAUDE.md` covering entities, auth policies, and program scoping.

Stack: Next.js 16, React 19, TanStack Query, Tailwind CSS v4, TypeScript. As `AGENTS.md`
says, check `node_modules/next/dist/docs/` before relying on memory of Next APIs. For example,
route protection lives in `proxy.ts`, not `middleware.ts`.

## Production safety

- Pushing to `main` **auto-deploys to production** (`.github/workflows/main_shining-stars-crm-app.yml`).
  Commit or push only when asked.
- Leave about 20 minutes between an API push and a website push: both run on one small server. A
  second website push waits for the first (`concurrency` in the workflow); a third replaces the one
  waiting.
- GitHub builds the site and packs what it runs on (`.github/scripts/package-for-azure.sh`), and the
  server only unpacks it. Don't move `npm install` or `next build` back to the server: that install
  was killed on Dec 22 2026 and the site was down for about 40 minutes.
- If a deploy fails, re-run it (`gh run rerun <id> --failed`, within 3 days), but only if it is the
  NEWEST run: re-running an older one puts that older version live, and both show green. After a
  cancelled or timed-out run Azure may still be working, so wait about 20 minutes first.
- The old version doesn't come back by itself. To undo a feature, revert its commit and push, keeping
  the packaging script and workflow. Go back to a run from before them only if they are the problem.
- A new file the site reads at RUN time (not build time) must be added to that script, or the site
  works locally and breaks when deployed.
- Don't add `clean: true` or `type: zip` to the deploy step. It wiped `node_modules` and took
  the site down.
- `NEXT_PUBLIC_API_URL` is baked in at **build time** (the GitHub Actions build step env). The
  Azure app setting does nothing for the `/backend` rewrite.
- If a feature needs a backend migration or new endpoints, the API must be deployed first.
- This repo is public. No secrets in files.

## Vocabulary

- **Star** in the UI = `Participant` in API types. Never say "student", "client", or "case" in UI copy.
- **Sites = programs** in the client's language. `Site` in the API is a classroom location.
- Games = "Curriculum Resources", Scripts = "Scripts & Lesson Plans", the tracker grid =
  "Weekly Data".
- Program **Track** (`PartTime` | `Pathways`) decides the progress framework. Never branch on
  program slug; production slugs are unpredictable (`manteca-pt`, `pathways:-manteca`).

## Conventions

- Pages live in `app/(admin)/<area>/`, shared admin components in `app/(admin)/components/`,
  and app-wide components in `app/components/`.
- API calls go only through `lib/api/<area>.ts` → `lib/api/client.ts`, which calls
  `/backend/*`. `next.config.ts` rewrites that to the API, so auth cookies stay first-party.
  Response types live in `lib/types/api.ts` and must be kept in sync with backend DTOs by hand.
  Use `describeApiError` for user-facing error text.
- Reuse the existing helpers: `lib/starStatus`, `staffRoles`, `staffOptionLabel`,
  `attendanceStatus`, `tshirtSizes`, `programColor`, `format`, `linkify`, and the components
  `ProgramPills`, `StarStatusFilter`, `TierFilter`, `EmptyState`, `Skeleton`.
- `useAuth().canManage` mirrors the backend `ManagementWrite` policy. Hide controls the user
  can't use. A button that 403s silently has caused several "nothing happens" reports.
- `proxy.ts` `ADMIN_ONLY_PREFIXES` must match the Admin-only API endpoints.
- Modals never close on backdrop click (users lost typed data). Close with X, Cancel, or Escape.
- Any new iframe or embed needs a CSP entry in `next.config.ts`. `frame-src` was missing once
  and PDF previews rendered blank.
- No mock or demo fallbacks in production paths. Demo rows rendering in prod caused
  "Save does nothing" bugs twice.
- Program colors come from each program's `colorHex`: use inline `programTint(colorHex)`, looking the
  program up by id in `usePrograms()` when the row has no `colorHex`. Never build a class or variable
  from the slug (`.ss-dot.<slug>`, `var(--<slug>-fill)`): two of the three live slugs contain a colon,
  so those rendered colourless until Dec 2026. Documents' four fixed tags are the exception.
- A date, month or tap that loads data by hand must drop an answer that is no longer the latest:
  typing a date asks for several days on the way, and a slow one once replaced the day picked. Copy
  `cardsSeq` in `attendance/page.tsx`, or an `active` flag cleared by the effect. A save that finishes
  after the month was changed must not be written into the new month, and a month is read only after its
  own saves are in: use `lib/usePendingSaves` (`save` in `students/_tracker.tsx` shows both).
- Attendance marks go through `useSavingMarks` (`attendance/_failed-marks.tsx`): `sendMark` keeps one star's
  marks in order, anything that reads a register passes it through `newestMarks`, and Submit stops when
  `marksDone` says a mark failed, or the old mark is locked in.
- "Today" is `localDateKey()` / `localMonthKey()` from `lib/format`, never
  `toISOString().slice(...)` (UTC flips to tomorrow after ~5 pm Pacific).
- Write `{" "}` after an expression or element when the text that follows has an entity (`&apos;`) and
  wraps onto another line. Next 16.2 drops that text's leading space ("Manteca PTteam").
- Accessibility: WCAG 2.1 AA. Color is never the only signal, and tap targets are at least 34px.

## Client rules that shape the UI

- Star documents and staff onboarding are **Admin-only**. Hide the widgets for everyone else.
- Delete is soft delete for stars and volunteers.
- Attendance: teachers mark Present/Absent, can submit, and can reopen a session within 7 days
  of the class (API setting `Attendance:TeacherReopenDays`; it 403s with the reason after that,
  so show the message, don't hide the button). Managers reopen any time. Only managers see
  Rescheduled / Not scheduled and the Clear button, except that a teacher gets Not scheduled where the
  API says `mayMarkNotScheduled`. Tapping a mark twice never clears it (iPad
  double-taps did). A mark that fails to save is undone and its star named in `FailedMarksBar`, which
  stays until that star saves; don't report it through the page's one shared error line.
- In the register, group and order rows by the star's days (`offDay`), never by their mark, and don't let
  anything above the list appear after the first mark: a moving row sends the next tap to the wrong star.
- Submit re-reads the register with `recheckBeforeSubmit`, not a plain GET: the API then blanks an automatic
  Not scheduled whose days have changed, so that star is asked about before the marks lock.
- Class days: use `lib/classDays` and `ClassDaysPicker`. `ignored` days name a weekday the program no
  longer meets; the star is expected at every class until someone picks again. Only people who can change
  days see "Check class days".
- Closed days show on the Calendar whatever the program filter says. A closed program with nothing marked
  sits under "No class" on Attendance, with "Take attendance anyway".
- Show a star's `displayName` (or `participantName`): the API puts the preferred name first. Use
  `fullName` only in edit forms and CSVs. Search both.
- Former and not-interested stars raise no POS / IPP alerts (`raisesRenewalAlerts`).
- Dashboard alerts are built in `dashboard/_alerts.ts`. Dated ones have a key and can be dismissed (two
  weeks, that person only); running totals can't. Keep the key format: changing it brings back
  everything people dismissed.
- Count days to a date with `daysUntil` (`lib/format`), never from `Date.now()`: that is one too many
  before noon.
- Read a page's `?params` with `useSearchParams`, not `window.location`: on a click from another page
  the address bar still shows that page when the new one first renders.
- After a full load on `/tasks?edit=…`, Next sends other `/tasks` links back to that address until it has
  fetched them. So Tasks drops its `?params` once it has read them, and the plain page is linked as
  `/tasks?view=project`.
- If a tap makes a delete button appear, or moves the next row up, ignore a tap that comes right after
  (`isDoubleTap` and `rowsMovedAt` in `attendance/_events.tsx`). iPad double-taps have cleared marks before.
- A teacher only sees their programs' stars. An empty screen for a teacher usually means an
  unlinked staff record, not a bug.
- Dual-enrolled stars show under both programs (match `programId` OR `secondaryProgramId`).
- **Report a problem** sits in the sidebar for everyone; `/bug-reports` is Admin-only. The form sends
  the page, screen size and `lib/recentFailures` (kept in memory, cleared at sign-in and sign-out:
  classrooms share an iPad). Never put a query string or star data in `recordFailure`.
- **Uploads are capped at 10 MB** (`MAX_UPLOAD_BYTES` in `lib/files`), matching the API. Next cuts a
  proxied body at `experimental.proxyClientMaxBodySize` in `next.config.ts` (11 MB), so raise all
  three together.
- A star's teacher is set on the **Roster only**; Per-Star Planning and Weekly Data show it read-only.
  A quarter with no row yet shows last quarter's teacher ("Ann (from Q4 2026)"). The first save of any
  field keeps that teacher, and picking "Unassigned" must send `unassign: true` or the API keeps them
  too (`save()` in `roster/page.tsx`).
- A missing `primaryTier` shows as "Not set" (`tierKey` in `TierFilter`), never Novice.
- The Roster picker and the teacher chips (Per-Star Planning, Weekly Data) list teaching staff only
  (`isTeachingRole`: Teacher, Teacher Assistant), so admins and coordinators don't "populate in
  data". The picker puts the row's program first and warns when someone outside it is picked.

## Reports

- Use `DateRangePicker` and `lib/dateRange` for any report dates, and `lib/csv` for any CSV (it stops a
  typed `=` from running as a formula in Excel). Record a download with `recordExport`.
- `buildReport` (`lib/starReport.ts`) makes the star report as plain blocks; the preview and the PDF both
  draw those, so change the content there and never in only one of them.
- The PDF is made in the browser. `pdfmake` is a **devDependency on purpose**: it is bundled at build and
  loaded only when someone makes a PDF, so it never goes on the server. Keep importing it lazily.
- A saved report's document name is its title, dates included, and that is how a second save knows it is
  the same report. Changing the wording of a title makes duplicates.
- Notes, the IPP summary and date of birth are off until ticked. Keep any new personal detail that way.
- The PDF font has no arrows, ticks, emoji or non-Latin/Cyrillic/Greek letters. `printable` in
  `lib/starReport.ts` swaps them for the preview and the PDF alike; what it can't swap shows as "?" in both.
- "Not in this report" is built from the unticked boxes, so an unticked section's details must not print
  anywhere else (locations once stayed in the class table).
- A 6-month report saved for a whole list uses each star's own dates, not the dates of the star on screen.
- A missing attendance rate is null and shows as a dash, never 0% (`attendanceRatePct`).

## Repeat (events and tasks)

- The API returns a repeating event once per occurrence: `date` is the occurrence, `id` the series,
  `seriesStart` the first one. Key rows by `${id}:${date}`, not `id`, or a weekly series collides.
- Editing or removing an occurrence asks This event / This and following / All events, and passes
  `scope` + `occurrence` to `calendarApi`. After any save, reload the months; don't splice.
- "3rd Sunday" / "last Friday" is `monthlyOn`. What a date allows comes from `monthlyChoices`, and
  `fitMonthlyOn` adjusts the pick when the date moves; both mirror the API's `RecurrenceRule`, which
  refuses anything else.
- Use `RepeatPicker` and `lib/repeat` (`repeatSummary`, `repeatToDto`) rather than new copies.
  Show a repeat with an icon and words, never colour alone.

## Before handing work back

Run `npm run typecheck`, `npm run lint`, and `npm run build`. Some lint errors already exist on
main; don't add new ones.

## Debugging lessons

"Button does nothing": check `disabled` gating, silent 403s, and mock or demo rows before
anything else.
