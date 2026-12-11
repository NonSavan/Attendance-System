# Architecture, Database & Security

## 1. System architecture

```
┌───────────────────────────────────────────────────────────────────────┐
│                          Browser (Student / Lecturer / Admin)          │
│  GitHub Pages SPA  (docs/)  — HTML + CSS + ES modules                  │
│                                                                        │
│  views ──► api.js ──► fetch(API_URL, POST text/plain JSON)             │
│  token stored in localStorage (opaque session id only)                 │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ HTTPS
                                ▼
┌───────────────────────────────────────────────────────────────────────┐
│            Google Apps Script Web App  (apps-script/)                  │
│                                                                        │
│  Code.gs        doGet/doPost ─► parseRequest ─► ROUTES ─► handler      │
│  Auth.gs        login / sessions / requireSession / requireRole        │
│  Data.gs        reference lists + scoping                              │
│  Attendance.gs  sheet, bulk save, corrections, history
  Checkin.gs     QR/code sessions + lecturer approval                 │
│  Reports.gs     percentages + student view                             │
│  Dashboard.gs   aggregation                                            │
│  Admin.gs       metadata-driven CRUD + users                           │
│  Utils.gs       DAO, PBKDF2, LockService, JSON responses               │
│                                                                        │
│  Runs as the deploying account. No public sheet access.                │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ SpreadsheetApp (private, authenticated)
                                ▼
┌───────────────────────────────────────────────────────────────────────┐
│                     Google Sheets database (private)                   │
│  Majors · AcademicYears · Semesters · Classes · Students · Lecturers   │
│  Subjects · SubjectAssignments · Users · Attendance ·                  │
│  AttendanceAuditLog · Sessions(internal)                               │
└───────────────────────────────────────────────────────────────────────┘
```

Self check-in adds two sheets: `CheckinSessions` (short-lived lecturer sessions with
a random token + 6-character code) and `CheckinRequests` (one student request per
session, approved or rejected by the assignment owner).

**Why this stack works**

- GitHub Pages is static; Apps Script is the only backend and exposes one JSON
  endpoint. There is no server to patch or pay for.
- The browser never talks to Sheets directly. It only knows the public Web App
  URL and an ephemeral session token.
- The Sheet is **not** shared publicly. Apps Script reads/writes it with the
  deploying account's own permission.

---

## 2. Hierarchical data model

```
University
└── Major                       (Majors)
    └── Academic Year           (AcademicYears)
        ├── Semester            (Semesters)
        └── Class               (Classes)
            └── Student         (Students)
    └── Subject                 (Subjects)
        └── SubjectAssignment   (SubjectAssignments)
              ├── Class
              ├── Semester
              ├── Academic Year
              └── Lecturer      (Lecturers)
                    └── Attendance (Attendance) ──► AttendanceAuditLog
```

A **SubjectAssignment** is the pivot: *“subject X is taught to class Y by
lecturer Z in semester S of academic year A.”* Attendance is always recorded
against an assignment, which is what lets a subject have different lecturers,
classes or terms over time.

---

## 3. Google Sheets schema

Every tab has a stable header row. All identifiers are unique opaque IDs — names
are never used as keys. `Active` enables soft-deactivation instead of deletion so
history is preserved.

### Majors
| Column | Type | Notes |
|---|---|---|
| MajorID | text | PK, e.g. `MAJ-NET` |
| MajorCode | text | unique short code, e.g. `NE` |
| MajorName | text | e.g. `Network Engineering` |
| Description | text | |
| Active | bool | |
| CreatedAt | ISO datetime | |

### AcademicYears
| Column | Type | Notes |
|---|---|---|
| YearID | text | PK |
| MajorID | text | FK → Majors |
| YearLabel | text | generation label, e.g. `2025-2026` |
| StartDate / EndDate | date | |
| Active | bool | |
| CreatedAt | ISO | |

### Semesters
| Column | Type | Notes |
|---|---|---|
| SemesterID | text | PK |
| YearID | text | FK → AcademicYears |
| MajorID | text | FK → Majors |
| SemesterName | text | e.g. `Semester 1` |
| StartDate / EndDate | date | |
| Active | bool | |
| CreatedAt | ISO | |

### Classes
| Column | Type | Notes |
|---|---|---|
| ClassID | text | PK |
| MajorID | text | FK → Majors |
| YearID | text | FK → AcademicYears |
| ClassName | text | e.g. `NE Year 2 - Group A` |
| Description | text | |
| Active | bool | |
| CreatedAt | ISO | |

### Students
| Column | Type | Notes |
|---|---|---|
| StudentID | text | PK |
| StudentCode | text | unique, e.g. `NE24-001` |
| FullName | text | |
| Gender | text | |
| Email | text | |
| Phone | text | |
| ClassID | text | FK → Classes |
| MajorID | text | FK → Majors |
| Active | bool | |
| CreatedAt | ISO | |

### Lecturers
| Column | Type | Notes |
|---|---|---|
| LecturerID | text | PK |
| FullName | text | |
| Gender | text | |
| Email | text | |
| Phone | text | |
| Title | text | e.g. `Lecturer` |
| Active | bool | |
| CreatedAt | ISO | |

### Subjects
| Column | Type | Notes |
|---|---|---|
| SubjectID | text | PK |
| SubjectCode | text | unique, e.g. `NE301` |
| SubjectName | text | |
| Credits | number | |
| MajorID | text | FK → Majors |
| Active | bool | |
| CreatedAt | ISO | |

### SubjectAssignments
| Column | Type | Notes |
|---|---|---|
| AssignmentID | text | PK |
| MajorID | text | FK → Majors |
| YearID | text | FK → AcademicYears |
| SemesterID | text | FK → Semesters |
| ClassID | text | FK → Classes |
| SubjectID | text | FK → Subjects |
| LecturerID | text | FK → Lecturers |
| Active | bool | |
| CreatedAt | ISO | |

### Users
| Column | Type | Notes |
|---|---|---|
| UserID | text | PK |
| Username | text | unique |
| PasswordHash | text | `pbkdf2$sha256$<iterations>$<salt>$<hash>` |
| PasswordSalt | text | salt (also embedded in hash) |
| Role | text | `Admin` \| `Lecturer` \| `Student` |
| LinkedID | text | LecturerID / StudentID, empty for Admin |
| FullName | text | |
| Email | text | |
| Active | bool | |
| CreatedAt | ISO | |
| LastLogin | ISO | |

### Attendance
| Column | Type | Notes |
|---|---|---|
| AttendanceID | text | PK |
| MajorID / YearID / SemesterID / ClassID / SubjectID / LecturerID | text | denormalised FKs for fast reports |
| AssignmentID | text | FK → SubjectAssignments |
| StudentID | text | FK → Students |
| AttendanceDate | date | `YYYY-MM-DD` |
| Session | text | e.g. `Regular`, `Morning` |
| Status | text | Present / Absent / Late / Excused |
| Notes | text | |
| RecordedBy | text | UserID |
| CreatedAt / UpdatedAt | ISO | |

**Uniqueness rule:** `(StudentID, SubjectID, ClassID, AttendanceDate, Session)`.
The backend enforces it under a `LockService` script lock, so a student can never
have two records for the same session and duplicate submissions are impossible.

### AttendanceAuditLog
| Column | Type | Notes |
|---|---|---|
| LogID | text | PK |
| AttendanceID | text | FK → Attendance |
| Action | text | `CREATE` or `UPDATE` |
| OldStatus / NewStatus | text | |
| OldNotes / NewNotes | text | |
| ChangedBy | text | UserID |
| ChangedAt | ISO | |
| Reason | text | optional justification |

### Sessions *(internal, not part of the academic model)*
| Column | Type | Notes |
|---|---|---|
| SessionID | text | PK — the opaque bearer token |
| UserID | text | FK → Users |
| Role | text | snapshot |
| CreatedAt / ExpiresAt / LastSeen | ISO | 12-hour TTL |
| UserAgent | text | reserved |

---

### CheckinSessions
| Column | Type | Notes |
|---|---|---|
| CheckinSessionID | text | PK, e.g. `CHK-...` |
| AssignmentID / MajorID / YearID / SemesterID / ClassID / SubjectID / LecturerID | text | denormalised FKs |
| AttendanceDate | date | `YYYY-MM-DD` |
| Session | text | e.g. `Regular` |
| Token | text | 256-bit random token encoded in the QR URL |
| Code | text | short manual fallback code, unique among open sessions |
| Status | text | `Open` / `Closed` / `Expired` |
| ExpiresAt | ISO | 15 / 30 / 60-minute scan window (default 15); editable while open |
| CreatedBy / CreatedAt / ClosedAt | text/ISO | audit fields |

### CheckinRequests
| Column | Type | Notes |
|---|---|---|
| RequestID | text | PK, e.g. `REQ-...` |
| CheckinSessionID | text | FK → CheckinSessions |
| AssignmentID / StudentID | text | FK → SubjectAssignments / Students |
| Status | text | `Pending` / `Approved` / `Rejected` / `Expired` |
| RequestedAt / DecidedAt | ISO | |
| DecidedBy | text | UserID of the approving lecturer |
| AttendanceID | text | created/linked Attendance row after approval |
| Note | text | student note or decision reason |

Approval writes through the same locked attendance writer as manual marking
(`applyAttendanceRecords`), so the uniqueness rule still holds and an existing
record is linked instead of duplicated.

## 4. Relationships

```
Majors 1 ──< AcademicYears 1 ──< Semesters
  │                │                 │
  │                └──< Classes 1 ──< Students
  │                         │
  └──< Subjects             │
         │                  │
         └──< SubjectAssignments >──┘
                    │  │  │
                    │  │  └──< Attendance >── AttendanceAuditLog
                    │  └──────< Lecturers
                    └─────────< Semesters / AcademicYears

Users 1 ──< Sessions
Users.LinkedID ─▶ Students.StudentID or Lecturers.LecturerID
```

---

## 5. Authentication approach (read this before login)

### Recommended approach for GitHub Pages + Apps Script

Use **server-issued opaque bearer tokens** with **PBKDF2 password hashing** —
exactly what this codebase implements.

**Login flow**

```
Browser                          Apps Script                        Sheets
  │  POST {action:"login",          │                                  │
  │        username,password} ────► │  find user, verify PBKDF2 hash ─►│ Users
  │                                 │  rate-limit failed attempts      │
  │                                 │  create random token (2×UUID) ──►│ Sessions
  │  ◄── {token, user{role,...}} ───│                                  │
  │                                                                     │
  │  store token in localStorage                                        │
  │  every request: {action, token, payload} ──► requireSession(token) ─►│
  │  ◄── data or {ok:false,error}  ◄── requireRole(roles)               │
```

**Why not the alternatives?**

| Option | Verdict |
|---|---|
| Google Sign-In / OAuth | Strongest, but adds Google Cloud project + consent-screen setup and restricts users to Google accounts. Good upgrade path. |
| Firebase Auth | Excellent, but introduces an external dependency and a second identity store. |
| Cookies / HttpOnly | Apps Script Web Apps cannot set arbitrary `Set-Cookie`/HttpOnly headers, so not usable. |
| HTTP Basic | Sends credentials on every request; no logout; bad with CORS. |
| **Opaque token + PBKDF2 (chosen)** | Fits Apps Script, simple, revocable, role-aware, no external deps. |

**Password storage:** PBKDF2-HMAC-SHA256, 1000 iterations, 16-byte random salt,
32-byte derived key. The plain password is never stored or logged. Verification is
constant-time string comparison of hex digests.

**Session security:** tokens are 256-bit random values, expire after 12 hours,
are revocable (`logout`), are invalidated on password change, and every request
re-reads the user from `Users` so deactivating an account kills its access.

**Role enforcement:** the router checks the required role **server-side** for every
protected action. The frontend only hides UI; it is never trusted.

**Recommendation for maximum security (optional upgrades):**
1. Keep the Web App deployment access as **“Anyone”** but require tokens for all
   data (already done). If the app is internal-only, use **“Anyone with Google
   account”** for an extra gate.
2. Add a strict **Content-Security-Policy** meta tag and keep all output escaped
   (already escaped via `esc()`).
3. Put Cloudflare in front of the Pages domain for TLS, caching and WAF/rate rules.
4. Enable 2-step verification on the Google account that owns the Sheet/Script.
5. Rotate the admin password and review `AttendanceAuditLog` periodically.

### Security limitations of Google Apps Script (be aware)

- **The Web App URL is public** when access is “Anyone”. Security relies on the
  token check, not on secrecy of the URL.
- **No HttpOnly cookies** → the token lives in `localStorage` and is therefore
  exposed to XSS. This app escapes all dynamic output, but a strict CSP and
  careful future changes are required.
- **No real IP-based rate limiting.** Failed logins are counted per username in
  `CacheService` (5 attempts → 10-minute lock). Distributed brute force is only
  mitigated by strong passwords and Cloudflare.
- **`LockService` is not a database transaction.** It serialises writes inside one
  execution and prevents concurrent duplicate submissions, but a crash mid-write
  is not rolled back.
- **Quotas and speed.** Apps Script has daily quotas and Sheets reads are slow;
  this design is ideal for a department (hundreds of students), not a whole
  university.
- **No native CORS preflight.** Requests use `text/plain` JSON bodies so the
  browser treats them as “simple” requests.
- **Do not publish the Sheet.** Keep it private; never use “Anyone with the link”.
  The script must “execute as the deploying user”.

---

## 6. Backend API

**Request envelope**

```json
{ "action": "saveAttendance", "token": "<session-token>", "payload": { } }
```

**Response envelope**

```json
{ "ok": true,  "data": { } }
{ "ok": false, "error": { "code": "FORBIDDEN", "message": "..." } }
```

| Action | Roles | Payload (highlights) | Returns |
|---|---|---|---|
| `ping` | public | — | app/version/time |
| `login` | public | `username,password` | `token,user` |
| `logout` | any | — | `loggedOut` |
| `me` | any | — | public user |
| `changePassword` | any | `currentPassword,newPassword` | `changed,token` |
| `getMajors` | any | optional filters | majors |
| `getAcademicYears` | any | `majorId?` | years |
| `getSemesters` | any | `yearId?,majorId?` | semesters |
| `getClasses` | any | `majorId?,yearId?` | classes |
| `getSubjects` | any | `majorId?,subjectIds?` | subjects |
| `getLecturers` | any | — | lecturers |
| `getStudents` | Admin, Lecturer | `classId?,majorId?` | students |
| `getAssignments` | any | filters | enriched assignments (scoped) |
| `getAttendanceSheet` | Admin, Lecturer | `assignmentId,date,session` | students + saved statuses |
| `saveAttendance` | Admin, Lecturer | `assignmentId,date,session,records[]` | created/updated counts |
| `updateAttendance` | Admin, Lecturer | `attendanceId,status,notes,reason` | updated record |
| `getAttendanceHistory` | any (scoped) | filters, `page?,pageSize?` (22 default, max 200), `all?` | enriched records + total/page metadata; only the requested page is enriched |
| `getAttendanceReport` | any (scoped) | filters | per-subject aggregates |
| `getStudentAttendance` | any (scoped) | `studentId?` | student summary |
| `getAttendanceAudit` | Admin | `attendanceId?` | audit log |
| `startCheckin` | Admin, Lecturer | `assignmentId,date,session,ttlMinutes?,force?` | open/resumed session with token + code; `ttlMinutes` is 15/30/60 |
| `updateCheckinDuration` | Admin, Lecturer | `checkinSessionId,ttlMinutes` | open session with a new expiry |
| `getCheckinSession` | Student | `token` or `code` | session detail + own request status |
| `submitCheckin` | Student | `token` or `code`, `note?` | `Pending` / `Approved` / `AlreadyRecorded` |
| `getCheckinRequests` | Admin, Lecturer | `checkinSessionId` | session + requests + summary |
| `decideCheckin` | Admin, Lecturer | `requestId,decision,status?` | approved (with attendance) or rejected |
| `closeCheckin` | Admin, Lecturer | `checkinSessionId` | closed session + expired pending count |
| `getDashboard` | any (scoped) | — | counts, today, by-subject, recent |
| `adminList` | Admin | `entity,filters?` | rows |
| `adminGet` | Admin | `entity,id` | row |
| `adminSave` | Admin | `entity,id?,record` | saved row |
| `adminDeactivate` | Admin | `entity,id` | `deactivated` |
| `getBackupInfo` | Admin | — | configured destination, last backup info, per-sheet counts |
| `backupDatabase` | Admin | `spreadsheetId` (ID or full URL) | destination URL, timestamp, sheet/row counts |

**Scoping built into the backend**

- `Lecturer` — reads and writes only assignments where `LecturerID = their linkedId`.
- `Student` — history/report/student view only for their own `StudentID`.
- `Admin` — everything.

---

## 7. Frontend modularity

- `config.js` — only non-secret settings (`API_URL`).
- `api.js` — one place for request/response handling and error mapping.
- `store.js` — session persistence only.
- `cache.js` — stale-while-revalidate cache; cached pages paint before refresh.
- `ui.js` — presentation helpers (escaping, toasts, modals, CSV).
- `app.js` — shell + hash router; decides which views a role can open.
- `views/*` — one file per screen. Pages paint a zeroed/placeholder shell first,
  then fill values as responses arrive. History records are fetched 22 per page
  and the `<` / `>` buttons request the previous/next server page. The summary
  table is paged the same way (22 rows) without re-querying.
- `views/checkin.js` — student self check-in (`#/checkin/<token>` or manual code);
  `views/attendance.js` hosts the lecturer QR modal and approval poller.
- `vendor/qrcode-generator.js` — vendored MIT QR encoder (no CDN, no token leaves
  the browser).

There is **no major-specific logic in the frontend**. Majors, subjects, classes
and lecturers all come from the API, so the admin can add Cybersecurity or any
other major in the UI without touching source code.

---

## 8. Future expansion

- **New major:** Admin → Majors → Add. Set its **Generation** (academic year) in
  the same form, then add its semesters, classes, subjects, lecturers, assignments
  and students. No code change.
- **Generations:** a generation *is* an `AcademicYears` row. Edit it from the major's
  form or from **Admin → Generations**; reports print the generation under the title.
- **Multiple academic years/semesters:** create additional `AcademicYears`/
  `Semesters` and assign subjects per term.
- **Different lecturer per term:** create a new `SubjectAssignment`; old attendance
  stays tied to the old assignment.
- **Reporting/analytics:** extend `Reports.gs` with new aggregation actions; the
  generic `admin*` endpoints already cover new reference tables if you add them to
  `SHEETS` and `ENTITIES`.
- **Stronger auth:** swap `Auth.gs` login for Google Identity / Firebase while
  keeping the same token envelope used by the rest of the API.
