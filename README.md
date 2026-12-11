# University Attendance Management System (UAMS)

A serverless attendance platform for a university department, built for the
**Network Engineering** major today and designed to add **any number of majors**
( Cybersecurity, Computer Science, IT, … ) later **without changing code**.

- **Frontend:** HTML5 + CSS3 + vanilla ES-module JavaScript SPA (no build step)
- **Frontend hosting:** Cloudflare Pages (GitHub Pages also works)
- **Backend:** Google Apps Script Web App (single JSON API)
- **Database:** Google Sheets (private, never public)
- **Transport:** HTTPS `fetch` from the browser to the Web App

> No Node.js / PHP / MySQL server. No credentials in the frontend.

---

## Highlights

- Role-based access: **Administrator / Lecturer / Student**
- Cascading attendance flow: Major → Generation (Academic Year) → Semester → Class → Subject → Date
- **Generations:** a major's generation is its academic year (e.g. `2025-2026`); edit it in Administration → Majors and it appears on reports
- Attendance statuses: **Present, Absent, Late, Excused**
- Duplicate-proof saving (one record per student + subject + class + date + session)
- **QR self check-in:** lecturer opens a session with a **15 / 30 / 60-minute** scan window (editable while open), students scan/enter a code, lecturer approves Present/Late
- **Evening sessions (5:30 PM start):** scans up to 5:45 PM are on time; later scans are **Late by the minutes since 5:30 PM**
- Corrections keep a full **audit log**
- **One-click database backup** into a separate Google Sheet (Admin → Backup)
- Metadata-driven admin console (add majors, subjects, classes, lecturers, users…)
- Dashboard with counts, today's summary, attendance % by subject and recent records
- Student self-service portal (read-only)
- Responsive academic UI with sidebar navigation, search/filter, toasts
- Instant page shells (zeroed placeholders) with background data refresh
- Server-side pagination for History & Reports (22 records per page, with `<` / `>` page buttons)
- CSV export for reports

---

## Project layout

```
attendance/
├─ README.md
├─ ARCHITECTURE.md            ← schema, relationships, auth & security notes, API
├─ DEPLOYMENT.md              ← step-by-step deployment to Sheets + GAS + GitHub + Cloudflare
├─ local-dev/                 ← DEV-ONLY local runner (see "Run locally")
│  └─ server.js               ← serves docs/ and executes the real .gs backend with a Sheets mock
├─ apps-script/               ← BACKEND (paste into the Apps Script editor)
│  ├─ appsscript.json         ← manifest (timezone, web app, scopes)
│  ├─ Config.gs               ← CONFIG, sheet headers, entity metadata
│  ├─ Utils.gs                ← errors, responses, sheet DAO, PBKDF2, dates
│  ├─ Auth.gs                 ← login, sessions, roles, password change
│  ├─ Data.gs                 ← reference reads + scoping helpers
│  ├─ Attendance.gs           ← sheet, bulk save, corrections, history
│  ├─ Reports.gs              ← percentages + student view
│  ├─ Dashboard.gs            ← dashboard aggregation
│  ├─ Admin.gs                ← generic CRUD + user management
│  ├─ Backup.gs               ← copy all tables into a separate Google Sheet
│  ├─ Setup.gs                ← one-time DB bootstrap + Network Engineering seed
│  └─ Code.gs                 ← doGet/doPost router + role enforcement
└─ docs/                      ← FRONTEND (GitHub Pages publishes this folder)
   ├─ index.html
   ├─ .nojekyll
   ├─ css/styles.css
   └─ js/
      ├─ config.js            ← API_URL + app settings
      ├─ api.js               ← typed fetch client
      ├─ store.js             ← session persistence
      ├─ ui.js                ← toasts, modals, badges, CSV
      ├─ app.js               ← shell + hash router
      └─ views/
         ├─ login.js
         ├─ dashboard.js
         ├─ attendance.js
         ├─ history.js
         ├─ admin.js
         ├─ myAttendance.js
         └─ profile.js
```

---

### Self check-in files

- `apps-script/Checkin.gs` — start/get/submit/approve/reject/close check-in sessions.
- `docs/js/views/checkin.js` — student scan/code entry screen and approval waiting state.
- `docs/js/vendor/qrcode-generator.js` — offline MIT QR encoder used by the lecturer modal.

## Running locally

There are two ways to preview the UI on `localhost`:

**A. Against the real Google Sheet (default).** Any static server works and the
frontend talks to the deployed Apps Script backend:

```bash
python -m http.server 8080 --directory docs
# or: npx serve docs
```

Open <http://localhost:8080> and log in (`admin / Admin@123`). This reads/writes
your **live** Sheet.

**B. Against the offline mock (no Google setup).** `local-dev/server.js` runs
the real backend code against an in-memory/persisted Sheets mock:

```bash
node local-dev/server.js                 # http://localhost:8080
# then open http://localhost:8080/?api=local
```

The mock is opt-in via `?api=local` (localhost only). Data is persisted to
`local-dev/data.json` (git-ignored); delete it to re-seed. Without the flag,
`localhost` also uses the live backend, exactly like GitHub Pages/your domain.

---

## Demo accounts (created by `setupDatabase()`)

| Role | Username | Password |
|------|----------|----------|
| Administrator | `admin` | `Admin@123` |
| Lecturer (KANN SAMBATH) | `kann.sambath` | `Lecturer@123` |
| Lecturer (THAI MENGHAK) | `thai.menghak` | `Lecturer@123` |
| Student | `student1` | `Student@123` |
| Student | `student2` | `Student@123` |

> Change these immediately after deployment (Admin → Users, or My Profile).
> QR check-in requires each student to have a login. Only `student1` and
> `student2` are seeded; create accounts for the rest under Admin → Users.
>
> Passwords are stored only as **PBKDF2-HMAC-SHA256** hashes.

---

## Quick start

1. **Backend:** follow `DEPLOYMENT.md` → create Sheet + Apps Script project →
   paste `apps-script/*` → run `setupDatabase()` → deploy as Web App.
2. **Frontend:** set `docs/js/config.js` → `API_URL` to your deployment URL.
3. **Host:** connect the GitHub repo to **Cloudflare Pages** (framework `None`,
   build command empty, output directory `docs`), or enable GitHub Pages on
   `/docs`.

Full instructions: **[DEPLOYMENT.md](DEPLOYMENT.md)**.
Design & security details: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

---

## Authentication at a glance

This stack cannot use HttpOnly cookies or a traditional server session, so UAMS
uses **opaque bearer tokens issued by the Apps Script backend**:

1. `login` sends a username + password over HTTPS.
2. The backend verifies the password against a **salted PBKDF2 hash**.
3. On success it creates a random session token stored in the private `Sessions`
   sheet (12-hour expiry) and returns it.
4. The browser stores the token in `localStorage` and sends it with every request.
5. Every protected action re-validates the token **and the user's role** on the server.

The password never leaves the login request as plain text for storage, and no
secret is ever placed in the frontend. See `ARCHITECTURE.md` for the full
discussion of the approach and Google Apps Script's security limitations.
