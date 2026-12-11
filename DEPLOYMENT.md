# Deployment Guide

This guide takes you from an empty Google account to a live attendance system on
your own domain. Follow the parts in order.

- **Part A — Database + backend** (Google Sheets + Apps Script)
- **Part B — Frontend** (GitHub Pages)
- **Part C — Custom domain** (Cloudflare)
- **Part D — End-to-end test**
- **Part E — Updating frontend and backend independently**

---

## Part A — Google Sheets + Apps Script backend

### A1. Create the spreadsheet

1. Go to <https://sheets.google.com> → **Blank spreadsheet**.
2. Rename it **UAMS Database**.
3. Leave it **private** (do not share; do not use “Anyone with the link”).

You do **not** need to create tabs manually — the setup script creates all of
them with the correct headers.

### A2. Create the Apps Script project

1. In the spreadsheet: **Extensions → Apps Script**.
   (This binds the script to the sheet, which is the simplest configuration.)
2. Delete the default `Code.gs` content.
3. Recreate each file below in the editor (the **+** button next to *Files*),
   using the **exact names**, and paste the matching file from `apps-script/`:

   | File to create | Paste from |
   |---|---|
   | `Code.gs` | `apps-script/Code.gs` |
   | `Config.gs` | `apps-script/Config.gs` |
   | `Utils.gs` | `apps-script/Utils.gs` |
   | `Auth.gs` | `apps-script/Auth.gs` |
   | `Data.gs` | `apps-script/Data.gs` |
   | `Attendance.gs` | `apps-script/Attendance.gs` |
   | `Checkin.gs` | `apps-script/Checkin.gs` |
   | `Reports.gs` | `apps-script/Reports.gs` |
   | `Dashboard.gs` | `apps-script/Dashboard.gs` |
   | `Admin.gs` | `apps-script/Admin.gs` |
   | `Backup.gs` | `apps-script/Backup.gs` |
   | `Setup.gs` | `apps-script/Setup.gs` |

> **Fastest / most error-proof path:** use the single bundled file
> `apps-script/ALL_IN_ONE.gs`. Delete **every** existing script file in the
> project (including any `*.gs.gs` or `appsscript.json.gs`), create **one**
> script named `Code`, and paste the whole `ALL_IN_ONE.gs` into it. It contains
> all twelve modules in the correct order and passes the same test suite. Never add
> `appsscript.json` as a *script* file — it is special (see step 4).

4. Open **Project Settings** (gear icon) → enable
   **“Show `appsscript.json` manifest file in editor”**.
5. Open `appsscript.json` and replace its contents with
   `apps-script/appsscript.json`. Key settings:
   ```json
   "timeZone": "Asia/Phnom_Penh",
   "runtimeVersion": "V8",
   "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
   ```
   (Change the timezone if your university is elsewhere.) If you don't need a
   custom manifest, just delete any `appsscript.json.gs` file and set the
   timezone in Project Settings instead.

> **Using an existing standalone project (like “University Attendance API”)?**
> It is not bound to a sheet, so open **Project Settings → Script Properties**
> and add `SPREADSHEET_ID = <the long id from your Google Sheet URL>`. `Config.gs`
> reads it at runtime so the id is never hard-coded in the frontend. You can do
> this even if the project already had an old script — point it at a **fresh,
> empty spreadsheet** so the schema is clean.

### A3. Initialise the database

1. In the editor, select the function **`setupDatabase`** from the dropdown and
   click **Run**.
2. Google asks for authorisation — choose the account, **Review permissions**,
   **Allow**. (The scopes are Sheets + Apps Script.)
3. Wait for it to finish. Return to the spreadsheet: the tabs are created and
   seeded with the Network Engineering demo data.

If you prefer a quick sanity check first, run **`selfTest`** and open
**Execution log**.

> **Upgrading an existing database (already seeded):** after pasting the new
> backend, run **`setupDatabase`** once more. It is safe/idempotent: it creates
> the new `CheckinSessions` and `CheckinRequests` tabs, then exits because the
> Majors tab is not empty. No existing data is changed. Do this before deploying
> the new Web App version.

**What gets seeded**

- Major: Network Engineering (`NE`)
- Academic year `2025-2026`, semesters 1 and 2
- Class `NE Year 2 - Group A`
- Lecturers: KANN SAMBATH, THAI MENGHAK, CHEA LIDA, CHAN SOKHEANG, MAO DA
- Subjects: NE301 Routing Protocols & Switching 1, NE302 Fiber Optic Technology,
  NE303 Data Analytics, NE304 Cloud Computing, NE305 OS Essentials
- One assignment per subject (subject + class + lecturer + semester 1)
- 8 sample students
- Users (see below)

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `Admin@123` |
| Lecturer | `kann.sambath` | `Lecturer@123` |
| Lecturer | `thai.menghak` | `Lecturer@123` |
| Student | `student1` | `Student@123` |
| Student | `student2` | `Student@123` |

> Change these after first login. Password hashing is PBKDF2-HMAC-SHA256.

### A4. Deploy the Web App

1. Click **Deploy → New deployment**.
2. Select **Web app**.
3. Set:
   - **Description:** `UAMS API v1`
   - **Execute as:** `Me (your account)`
   - **Who has access:** `Anyone`
     (The API still requires a valid session token for every protected action.)
4. Click **Deploy**, authorise if prompted.
5. **Copy the Web App URL** — it looks like:
   ```
   https://script.google.com/macros/s/AKfycb.../exec
   ```

> Your live endpoint is:
> `https://script.google.com/macros/s/AKfycbyZhj_ceCQn_Y_l9YbkkMpvSm3EqKWRDUjuYqZlh1lMoqbPdRbx_-uuEhhoIxtvdKDw/exec`
> `docs/js/config.js` (`PROD_API_URL`) is already pointed at it. This deployment
> runs the real backend against the **UAMS Database** sheet
> (`1DQYQ…mgMzk` — the full ID lives in Script Properties as `SPREADSHEET_ID`
> and is intentionally not published).
> (The older `AKfycby1…` and `AKfycbz1…` deployments are obsolete — ignore them.)
>
> The bare `/exec` URL returns `{"ok":false,"error":{"code":"BAD_REQUEST",...}}`
> — that is expected. Always append an action, e.g. `?action=ping`.

### A5. Verify the API

Open the Web App URL in a browser with `?action=ping`:

```
https://script.google.com/macros/s/<YOUR_ID>/exec?action=ping
```

You should see JSON like:

```json
{"ok":true,"data":{"app":"University Attendance Management System","version":"1.0.0","time":"..."}}
```

If you instead see an HTML login/permission page, the deployment access is not
“Anyone” or the deployment failed — re-check A4.

---

## Part B — Frontend on GitHub Pages

### B1. Point the frontend at the backend

Edit `docs/js/config.js`:

```js
export const CONFIG = {
  APP_NAME: 'University Attendance Management System',
  APP_SHORT: 'UAMS',
  API_URL: 'https://script.google.com/macros/s/<YOUR_DEPLOYMENT_ID>/exec',
  STORAGE_KEY: 'uams.session.v1',
  REQUEST_TIMEOUT_MS: 30000
};
```

`API_URL` is the only thing you must change. It is public and safe to commit.

### B2. Test locally (recommended)

ES modules must be served over HTTP (not `file://`). From the repository root:

```bash
# option 1
python -m http.server 8080 --directory docs
# option 2
npx serve docs
```

Open <http://localhost:8080>, log in as `admin / Admin@123`, and confirm the
dashboard loads. If login fails, see **Troubleshooting**.

### B3. Create the GitHub repository

```bash
cd attendance
git init
git add .
git commit -m "Initial UAMS frontend and backend"
git branch -M main
git remote add origin https://github.com/<your-user>/<your-repo>.git
git push -u origin main
```

### B4. Enable GitHub Pages

1. Repository → **Settings → Pages**.
2. **Source:** Deploy from a branch.
3. **Branch:** `main` · **Folder:** `/docs` → **Save**.
4. Wait ~1 minute. The site appears at
   `https://<your-user>.github.io/<your-repo>/`.
5. Because `docs/.nojekyll` is present, all JS/CSS files are served correctly.

`index.html` uses hash routing (`#/dashboard`), so no extra rewrite rules are
needed for deep links.

---

### B5. Cloudflare Pages (current hosting option)

GitHub Pages works, but this repository is also set up for Cloudflare Pages:

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Pick the repository; production branch `main`.
3. Framework preset **None**, **build command empty**, **build output directory
   `docs`**.
4. **Save and deploy.** The site appears at `https://<project>.pages.dev`; every
   push to `main` redeploys automatically. `.nojekyll` is harmless here, and hash
   routing means no rewrite rules are needed.

## Part C — Custom domain with Cloudflare

You need a domain whose DNS is managed by Cloudflare.

### C1. Add the site to Cloudflare

1. Log in to <https://dash.cloudflare.com> → **Add a site** → enter your domain.
2. Choose a plan (Free is fine) and copy the **nameservers** Cloudflare gives you.
3. At your domain registrar, replace the nameservers with Cloudflare’s.
4. Wait for Cloudflare to show the zone as **Active**.

### C2. DNS record for the frontend

For a subdomain such as `attendance.example.com`:

- Type: **CNAME**
- Name: `attendance`
- Target: `<your-user>.github.io`
- Proxy status: **Proxied** (orange cloud) — recommended for TLS/WAF.

For an apex domain, either use GitHub’s A records or a CNAME flattening rule.

### C3. Tell GitHub the domain

1. GitHub repo → **Settings → Pages → Custom domain** → enter
   `attendance.example.com` → **Save**.
2. GitHub will verify DNS (Cloudflare CNAME makes this immediate).
3. Enable **Enforce HTTPS** once the certificate is issued.
4. In Cloudflare, set **SSL/TLS → Overview → Full (strict)**.

Do **not** create a `CNAME` file in `docs/` if you rely on the GitHub UI setting;
the UI setting and a `docs/CNAME` file both work, but use only one.

---

## Part D — End-to-end test checklist

1. **Admin login** (`admin / Admin@123`) → dashboard shows seeded counts.
2. **Administration → Majors** → add “Cybersecurity” with code `CS`.
   *No code change required — this proves multi-major support.*
3. **Administration → Subjects** → add a subject under Cybersecurity.
4. **Administration → Users** → create a lecturer/student account, link it.
5. **Lecturer login** (`kann.sambath / Lecturer@123`) →
   **Mark Attendance** → choose Major/Year/Semester/Class/Subject/Date →
   mark Present/Absent/Late/Excused → **Save attendance** → success toast.
6. Save the **same session again with a changed status** → confirm it updates
   (no duplicate) and the change is recorded.
7. **History & Reports** → verify the corrected record, filter, and **Export CSV**.
   Records load 22 per page; use the `<` and `>` buttons to fetch the next or
   previous page. The summary stays visible while records refresh.
8. **Student login** (`student1 / Student@123`) → **My Attendance** shows only
   their own data, read-only.
9. **Profile** → change password → confirm you can log in with the new one.
10. Try opening Admin pages as a Lecturer/Student (edit the hash to `#/admin`) →
    you must be redirected; the backend also rejects the action with `FORBIDDEN`.

---

### QR check-in test (after Part D)

1. Sign in as `kann.sambath`, open **Mark Attendance**, choose the assignment/date
   and click **QR check-in** — the modal shows a QR, a code and a countdown.
2. On a phone, scan the QR (or open the app → **Check In** and type the code),
   sign in as `student1`, then **Confirm attendance** → status becomes
   **Waiting for approval**.
3. In the lecturer modal, choose **Present** or **Late** and click **Approve**;
   the student page flips to **Attendance recorded** and the sheet updates.
4. Submit again from the student page — it stays **Approved** (no duplicate).
   Try a rejected request and a closed/expired session to confirm the error
   states.
5. Only students need the `Student` role; non-owners get `FORBIDDEN`, and the
   15-minute default expiry (or **End check-in**) blocks new submissions.

## Part E — Updating frontend and backend independently

They are fully decoupled: the frontend only knows `API_URL`.

### Update the frontend only

1. Edit files under `docs/`.
2. `git add . && git commit -m "ui: ..." && git push`.
3. GitHub Pages redeploys automatically (or **Actions → Pages → Re-run**).
4. No backend change needed.

### Update the backend only (keep the same URL)

1. In the Apps Script editor, update the `.gs` files.
2. **Deploy → Manage deployments**.
3. Select the active deployment → **Edit (pencil)**.
4. **Version:** *New version* → **Deploy**.
5. The **same Web App URL** now serves the new backend; the frontend keeps working.

> If you create a **new** deployment instead, its URL changes — update
> `docs/js/config.js` and redeploy the frontend.

### Adding new API actions

1. Add the handler function (e.g. in `Reports.gs`).
2. Register it in `ROUTES` inside `Code.gs` with its allowed roles.
3. Redeploy a new backend version.
4. Call it from `docs/js/api.js`.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `No spreadsheet bound. Set Script Property SPREADSHEET_ID.` | Standalone script without the property, or the bound sheet was deleted. Set the Script Property (A2) or bind the script via Extensions → Apps Script. |
| Login returns `BAD_CREDENTIALS` with the demo password | `setupDatabase()` was not run, or the password was changed. Re-seed or reset via **Admin → Users** (set a new password). |
| Network/CORS error in the browser console | Deployment access is not **Anyone**, or `API_URL` is wrong/stale. Redeploy (A4) and update `config.js`. |
| Response is HTML, not JSON | You hit the script’s authorization page (wrong access) or an old URL that now requires sign-in. Redeploy with **Anyone**. |
| `FORBIDDEN` on an admin action | You are logged in as Lecturer/Student. Use an Admin account. |
| `SESSION_EXPIRED` / `UNAUTHORIZED` | 12-hour token expired or password changed. Log in again. |
| Redirect after a while / slow first call | Apps Script cold starts. First request can take a few seconds; retry logic is handled with a 30-second timeout. |
| Dates appear as serial numbers | Keep `AttendanceDate`/date columns as `YYYY-MM-DD`. The backend normalises dates on read; do not hand-edit them into `mm/dd/yyyy`. |
| Changes to backend not visible | Google caches the deployed version. Use **Manage deployments → Edit → New version** (Part E). |
| QR code opens a blank/404 page | The link is built from the page's own origin. Open the app at its final Cloudflare Pages/custom-domain URL, not a temporary local file, then start the session again. |
| QR check-in tabs missing | Run `setupDatabase()` once after deploying the new backend (Part A3). |
| `CHECKIN_CLOSED` / `CHECKIN_NOT_FOUND` | The session expired, was ended, or the code is wrong. Ask the lecturer to start a new session. |
| Duplicate attendance | Not possible: uniqueness is enforced under `LockService`. If you see two rows, they differ by `Session` or `Date` (check both). |

### Minimal permissions / scopes

`appsscript.json` requests:

- `https://www.googleapis.com/auth/spreadsheets` — read/write the database sheet
- `https://www.googleapis.com/auth/script.scriptapp` — deployment/runtime

No Drive, Gmail, or external scopes are needed.

### Backups

- In the Sheet: **File → Version history** gives automatic revisions.
- Periodically **File → Make a copy** to snapshot the database.
- Never make the Sheet public; the script account is the only writer.

**Copy the database into another Google Sheet (Admin → Backup)**

1. Create a second spreadsheet (e.g. `UAMS Backups`) and keep it private.
2. Sign in as an **Administrator**, open **Administration → Backup**.
3. Paste the destination spreadsheet's **URL or ID** and click **Back up now**.
   The destination is remembered for the next run.
4. Every run replaces the same-named tabs (`Majors`, `Students`, `Attendance`,
   …) in the destination and writes a `_BackupMeta` tab with the timestamp,
   the admin who ran it, and row counts.
5. Active login `Sessions` are intentionally **not** copied.

> The Apps Script runs as the account that deployed it, so that account — not
> the admin clicking the button — must have **edit access** to the backup sheet.
> The live database itself is rejected as a destination.
>
> The destination can also be fixed ahead of time with the Script Property
> `BACKUP_SPREADSHEET_ID` (Project Settings → Script Properties). The value is
> a spreadsheet ID, not a URL.
