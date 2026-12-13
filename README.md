# QUEUELESS — Salim Habib University

A complete digital queue management platform for Salim Habib University. It replaces physical waiting lines with numbered tokens, gives staff live counter controls, and gives administrators real-time analytics — all backed by a persistent SQLite database.

The app has **zero npm dependencies**. It runs on Node.js built-in modules (`http`, `crypto`, `node:sqlite`) plus a vanilla HTML/CSS/JavaScript single-page frontend.

---

## Requirements

- **Node.js 22.5 or newer** (uses the built-in `node:sqlite` module)
  - Verified on Node.js v24.20.0
  - Download: https://nodejs.org/
- Windows, macOS, or Linux
- No `npm install` required

Check your version:

```powershell
node --version
```

---

## Quick start (Windows)

### Easiest way

Double-click **`Start QUEUELESS.bat`** in this folder — or the **QUEUELESS** shortcut on your Desktop.

The launcher starts the server if it is not already running, waits for it to be ready, and opens:

```
http://localhost:3000
```

To stop the server, double-click **`Stop QUEUELESS.bat`**.

> **Do not open `public/index.html` directly.** QUEUELESS is a server application: it needs Node.js and the SQLite database, so opening the HTML file by itself will not work.

### Manual way

Open **PowerShell** in this folder and run:

```powershell
node server.js
```

Then open `http://localhost:3000` in your browser.

On first run, the database is created at `data/queueless.db`.

### First-time setup

There are **no demo accounts and no sample users, tokens, or activity**. A fresh database contains only:

- Salim Habib University
- Its seven service departments
- Default queue settings

To begin:

1. Choose **Create your account** on the login screen.
2. Enter your **full name**, **ID number**, **@shu.edu.pk email** and password.
3. The **first account becomes the Super Administrator**.
4. Sign in and create counters, assign staff and start serving students.

Every student, staff member, receptionist and administrator registers the same way. Accounts are stored persistently and users sign in with their own credentials afterwards.

### Alternative port

```powershell
$env:PORT=3001
node server.js
```

### Reset the database

Deletes all data and restores the clean Salim Habib University workspace:

```powershell
node scripts/reset-db.js
node server.js
```

After a reset, the first account you register becomes the Super Administrator again.

### npm scripts (optional)

If your PowerShell allows `npm`, these scripts are provided:

```powershell
npm start        # node server.js
npm run dev      # node --watch server.js
npm run reset-db # node scripts/reset-db.js
```

If `npm.ps1` is blocked by execution policy, just use the equivalent `node ...` commands above.

---

## Roles and permissions

| Role | What they can do |
|---|---|
| **Super admin** | Manage all organizations, switch the active workspace, and access every module in that workspace |
| **Admin** | Manage departments, counters, staff, students, settings, reports, walk-ins and queues |
| **Staff** | Work the live queue: call, start, complete, skip and recall tokens; view queue history |
| **Receptionist** | Register walk-in visitors, issue tokens, manage students/visitors and work the live queue |
| **Student** | Generate a token, track their live position, cancel an active token, view history and notifications |

Role checks are enforced on both the frontend routes and every backend API endpoint. User emails are restricted to the `@shu.edu.pk` domain.

---

## Feature modules

1. **Registration & login** — name, ID number, SHU email and password for every user; persistent sessions
2. **RBAC** — five roles with server-side authorization on every API route
3. **University dashboard** — live KPIs, volume/status/department charts, live queues and audit activity
4. **Department management** — create, edit, activate/deactivate and delete service departments
5. **Counter management** — create counters, assign staff, see current token and served-today counts
6. **Staff management** — create and manage staff, receptionist and administrator accounts
7. **Student management** — directory of registered students and walk-in visitors
8. **Digital token generation** — students choose a service and reason and receive a numbered token
9. **Queue management** — call next, call, start, complete, skip, recall and cancel tokens
10. **Live queue tracking** — real-time counter cards, waiting list and recently finished tokens
11. **Display board** — public-facing now-serving and waiting overview
12. **Walk-in registration** — front-desk visitor lookup/registration and instant token issuing
13. **Estimated waiting time** — calculated from queue depth and department service time
14. **Notifications** — in-app notifications for token lifecycle and announcements
15. **Queue history** — searchable, filterable, paginated token audit with CSV export
16. **Reports & analytics** — date/department filters, KPIs, trend/hourly/department charts and CSV export
17. **System settings** — queue parameters, working hours, announcement banner and audit trail

Live updates use **Server-Sent Events** (`GET /api/events`), so queues, boards and dashboards refresh automatically when tokens change.

---

## Project structure

```
.
├── Start QUEUELESS.bat       # Double-click launcher: starts server + opens browser
├── Stop QUEUELESS.bat        # Stops the local server
├── server.js                 # App entry point, SSE endpoint, graceful shutdown
├── package.json              # Zero-dependency npm scripts
├── scripts/
│   └── reset-db.js           # Remove the database for a clean first run
├── src/
│   ├── db.js                 # SQLite schema, migrations and clean initial workspace
│   ├── crypto.js             # scrypt password hashing
│   ├── http.js               # Router, JSON parsing, auth cookie, static SPA serving
│   ├── helpers.js            # Scoping, permissions, settings, notifications, audit log
│   ├── events.js             # SSE clients and broadcasting
│   ├── validate.js           # Input validation and API errors
│   └── routes/
│       ├── auth.js
│       ├── organizations.js
│       ├── departments.js
│       ├── counters.js
│       ├── users.js
│       ├── students.js
│       ├── tokens.js
│       ├── queue.js
│       ├── dashboard.js
│       ├── reports.js
│       ├── settings.js
│       └── notifications.js
├── public/
│   ├── index.html            # SPA shell
│   ├── css/styles.css        # Full responsive design system
│   └── js/
│       ├── app.js            # Entrypoint: boot, auth, shell, SSE wiring
│       ├── api.js            # Fetch wrapper
│       ├── store.js          # Client state and pub/sub
│       ├── router.js         # Hash router with role guards
│       ├── shell.js          # Sidebar, topbar, notification popover, org switcher
│       ├── ui.js             # Toasts, modals, forms, badges, tables, charts helpers
│       ├── icons.js          # Inline SVG icon set
│       ├── charts.js         # Lightweight SVG charts
│       └── views/            # One module per page (17 views)
└── data/
    └── queueless.db          # SQLite database (generated on first run)
```

---

## Data and persistence

- SQLite database: `data/queueless.db` (WAL mode, foreign keys enabled)
- Every account stores the user's full name, ID number and hashed password
- Sessions are stored in the `sessions` table and sent as an HTTP-only cookie (`ql_session`)
- Passwords are hashed with `scrypt` using a per-user random salt
- All management actions write an audit-log entry visible in **System settings → Audit trail**
- Deleting `data/queueless.db` and restarting returns to the clean university workspace

---

## API notes

All API responses are JSON under `/api/*`. Errors look like:

```json
{ "error": { "code": "validation_error", "message": "...", "details": {} } }
```

The frontend sends the session cookie automatically. Super-admin requests include `orgId` to scope the active workspace.

Useful endpoints:

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/dashboard`
- `GET /api/queue?deptId=...`, `GET /api/queue/board`, `POST /api/queue/next`
- `POST /api/tokens`, `POST /api/tokens/:id/:action` (`call`, `start`, `complete`, `skip`, `recall`, `cancel`)
- `GET /api/reports/summary|trend|hourly|departments|staff`
- `GET /api/settings`, `PUT /api/settings`

---

## Troubleshooting

**"Cannot reach the server" in the UI**
Make sure `node server.js` is running and you are visiting `http://localhost:3000`.

**Port already in use**
Set a different port before starting:
```powershell
$env:PORT=3001
node server.js
```
Then open `http://localhost:3001`.

**I forgot the admin password / want a fresh start**
```powershell
node scripts/reset-db.js
node server.js
```
Then register again; the first account becomes Super Administrator.

**`npm` is blocked on Windows**
Use `node server.js` directly — npm is not needed to run the app.

**Node version error**
Upgrade to Node.js 22.5+ because `node:sqlite` is not available in older releases.

---

## License

Provided for internal use at Salim Habib University.
