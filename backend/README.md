# DocuChain backend

This folder holds the DocuChain API. It starts as a **plan + starter
configuration**; the Django project is added in the first backend commit.

**Who does what, in order, with checkboxes: [`TASKS.md`](TASKS.md).**
Accounts & Auth copy-paste guide: [`ACCOUNTS-AUTH-SETUP.md`](ACCOUNTS-AUTH-SETUP.md).
Production checklist: [`SECURITY.md`](SECURITY.md).

The frontend is already written for a session-based Django API:

- `Frontend/js/api.js` sends `credentials: "include"` and `X-CSRFToken`.
- `Frontend/js/auth.js` has Django examples for login/register/password reset.
- `Frontend/DASHBOARD-API.md` is the source of truth for request/response
  shapes. Do not change an endpoint shape without updating that file and the
  frontend together.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Language | Python 3.12+ | Simple, well documented, good Django support. |
| Framework | Django 5 + Django REST Framework | The frontend already expects Django sessions and CSRF. DRF gives JSON, pagination, permissions and a browsable API for testing. |
| Database | MySQL 8.x (local server in development, managed MySQL in production) | The team chose MySQL. Use a separate local database per developer. |
| Auth | Django session cookie + CSRF | Matches `js/api.js`. No tokens in `localStorage`. |
| Files | Django `MEDIA_ROOT` in development, object storage in production | Serve documents through an authorized view, never a raw storage path. |
| Hashing | `hashlib.sha256` | Recompute on the server; never trust the client fingerprint. |
| Chain | Local anchor ledger first, Polygon Amoy optional later | The explorer can be fully demoed without wallets, gas or testnet downtime. |

> If the team prefers Node/Express, decide before work starts. The frontend
> would need its CSRF/session handling adapted, so Django is the recommended
> path unless everyone is stronger in JavaScript.

## Repository layout

```text
backend/
  manage.py
  requirements.txt
  .env.example
  config/            # settings, urls, wsgi/asgi
  common/            # shared permissions, pagination, base models
  accounts/          # Accounts & Auth
  documents/         # Person B
  verifications/     # Person B
  notifications/     # Person B
  audit/             # Person C (append-only audit log + log_event())
  adminpanel/        # Person C
  reports/           # Person C
  explorer/          # Person C
  blockchain/        # Person C (anchor service)
  media/             # ignored by Git
  staticfiles/       # ignored by Git
```

Each app listed above owns its own `urls.py` and is already included under
`/api/` in `config/urls.py`. Person B and Person C add their endpoints inside
their own `urls.py` and never need to edit `config/`. Settings changes (a new
package, middleware, allowed host) still go through Accounts & Auth.

## Run the API and the tests

```powershell
python manage.py runserver           # API + the static site at http://127.0.0.1:8000/
python manage.py test                # entire suite
python manage.py test accounts -v 2  # one app
python manage.py seed                # demo users (password Demo@2026)
```

In development the same server also serves the `Frontend/` pages, so open
<http://127.0.0.1:8000/pages/login.html> and sign in with a real account. The
API lives under `/api` on that origin, which keeps the session cookie and
`X-CSRFToken` simple. In production the pages come from any static host and
only `/api` is proxied to Django.

The tests talk to MySQL: Django creates and drops a temporary
`test_docuchain` database, so the MySQL server must be running and
`docuchain_user` needs privileges on `test_docuchain` too (see
[`ACCOUNTS-AUTH-SETUP.md`](ACCOUNTS-AUTH-SETUP.md) step 3).

## Team split (3 people)

Full task list with checkboxes: [`TASKS.md`](TASKS.md).

### Accounts & Auth — Core, login and shared pieces

**Owns:** `config/`, `common/`, `accounts/`, contact endpoint.

**Endpoints**

- `GET /api/me`, `PATCH /api/me`
- `POST /api/me/avatar`, `DELETE /api/me/avatar`
- `POST /api/auth/password`
- `POST /api/auth/logout` (frontend "Sign out" button)
- Login, register, logout and password-reset views used by the auth pages
- `POST /api/contact` (contact page)

**Pages:** `login.html`, `register.html`, `forgot-password.html`,
`profile.html`, `contact.html`

**Also owns:** project settings, database config, API routing, CORS/CSRF
setup, shared permissions (`IsAdmin`, `IsOwnerOrReviewer`), pagination and
error response format. **Deliver this first** so the other two can build.

Step-by-step instructions: [`ACCOUNTS-AUTH-SETUP.md`](ACCOUNTS-AUTH-SETUP.md).

### Person B — Documents, upload, verify and history

**Owns:** `documents/`, `verifications/`, `notifications/`.

**Endpoints**

- `GET /api/documents`, `GET /api/documents/{id}`, `GET /api/documents/stats`
- `POST /api/documents`
- `POST /api/documents/verify`
- `GET /api/verifications`, `GET /api/verifications/stats`
- `GET /api/notifications`, `POST /api/notifications/read`
- `GET /api/activity`

**Pages:** `dashboard.html`, `my-documents.html`, `upload.html`,
`verify.html`, `document-details.html`, `verification-history.html`

**Services:** file validation, SHA-256 hashing, duplicate detection, document
status transitions, verification records and the owner filter.

### Person C — Admin, reports, audit and explorer

**Owns:** `audit/`, `adminpanel/`, `reports/`, `explorer/`, `blockchain/`.

**Endpoints**

- `GET /api/admin/stats`, `GET /api/admin/stats/growth`
- `GET /api/admin/users`, `PATCH /api/admin/users/{id}`
- `GET /api/admin/reviews`, `POST /api/admin/reviews/{id}/decision`
- `GET /api/admin/activity`
- `GET /api/admin/reports/summary`, `GET /api/admin/reports/activity`
- `GET /api/admin/logs`, `GET /api/admin/logs/stats`
- `GET /api/explorer/stats`, `/blocks`, `/blocks/{height-or-hash}`,
  `/anchors`, `/search`

**Pages:** `admin-dashboard.html`, `user-management.html`, `reports.html`,
`blockchain-explorer.html`

**Services:** append-only audit logging, report aggregation, reviewer
decisions, and the anchor service (local ledger first).

### Shared interfaces to agree on first

1. `accounts.User` with `role` (`member | reviewer | admin`) — owned by A.
2. `documents.Document` with owner, fingerprint, status and anchor fields —
   owned by B.
3. `verifications.VerificationRecord` — owned by B; C reads it for reports.
4. `adminpanel.Review` — owned by C; decision updates the document status.
5. `audit.AuditLog` + `audit.services.log_event()` — owned by C, called by A
   and B. Never editable from the API.
6. `blockchain.Anchor` / `Block` — owned by C; B reads the anchor fields for
   document details and the verify result.

Keep cross-app writes behind a small service function. That keeps imports and
merge conflicts under control.

## First-time setup

Install **Python 3.12+** and **MySQL 8.x** first.

### 1. Create the MySQL database and user

Open the MySQL command line (or MySQL Workbench) as an administrator and run:

```sql
CREATE DATABASE docuchain CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'docuchain_user'@'localhost' IDENTIFIED BY 'ChangeThis@2026';
CREATE USER 'docuchain_user'@'127.0.0.1' IDENTIFIED BY 'ChangeThis@2026';

GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'localhost';
GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Use a real password (replace `ChangeThis@2026`), and put the same password in
`.env`.

### 2. Create the Python environment

From the repository root:

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

macOS/Linux:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

> Install the MySQL driver: the repo uses **PyMySQL**, not `mysqlclient`.
> `config/__init__.py` already calls `pymysql.install_as_MySQLdb()`, so
> Django's `mysql` engine works unchanged. `mysqlclient` is a compiled driver
> and Windows Application Control blocks its DLL on some machines — if you see
> `DLL load failed while importing _mysql`, that is this problem, and PyMySQL
> is the fix. Do not install both.

### 3. Tell Django to use MySQL

In `config/settings.py`, replace the generated `DATABASES` block with:

```python
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.mysql",
        "NAME": os.getenv("DB_NAME", "docuchain"),
        "USER": os.getenv("DB_USER", "docuchain_user"),
        "PASSWORD": os.getenv("DB_PASSWORD", ""),
        "HOST": os.getenv("DB_HOST", "127.0.0.1"),
        "PORT": os.getenv("DB_PORT", "3306"),
        "OPTIONS": {"charset": "utf8mb4"},
    }
}
```

Edit `.env` and set `DB_PASSWORD` to the password you used above. Keep
`DB_NAME`, `DB_USER`, `DB_HOST` and `DB_PORT` as they are unless your MySQL
server uses different values.

### 4. Create the tables and run the server

```powershell
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

The API runs at `http://localhost:8000/api/`.

## Connecting the frontend

1. `python manage.py runserver` already serves `Frontend/` at
   `http://127.0.0.1:8000/`, so `/api` is same-origin and session cookies +
   CSRF work normally. This is the recommended way to test.
2. The login, register, forgot-password and contact pages call the real API now
   (`Frontend/js/auth.js`). They work as soon as the server is running.
3. The dashboard-type pages (`dashboard.html`, `my-documents.html`, upload,
   verify, admin, reports, explorer) read `useMockData` and `mockAdminData` in
   `Frontend/js/config.js`. Both are `false` now: documents, verification,
   notifications, the admin console, reports and the explorer all call the
   live API.
4. A separate frontend dev server (for example Live Server on `:5500`) needs
   CORS with credentials and cross-site cookies, which is more fragile. The
   allowed origins are in `.env` (`FRONTEND_ORIGIN`) if you need it.

## API contract

Read `../Frontend/DASHBOARD-API.md` before writing a view. It documents:

- status codes (`401`, `403`, `404`, `409`),
- query parameters and pagination,
- field aliases accepted by the frontend,
- security rules (owner filtering, admin checks, CSRF, upload validation).

If a response must change, update the contract and the frontend in the same
pull request.

## Git workflow

### For the admin

1. **Add collaborators:** repository → Settings → Collaborators and teams →
   Add people → choose **Write** access.
2. **Protect `main`:** Settings → Branches → Add branch protection rule →
   `main` → Require a pull request before merging (1 approval) and disallow
   force pushes.
3. Everyone works on a feature branch and opens a pull request. Review, test,
   then merge with **Squash and merge**.
4. After a merge, update your local copy:

   ```bash
   git switch main
   git pull origin main
   ```

### For each person

```bash
git switch main
git pull origin main
git switch -c backend/documents
# edit, test, commit
git add .
git commit -m "Add document upload and list endpoints"
git push -u origin backend/documents
```

Open a pull request on GitHub. Before asking for review:

```bash
git fetch origin
git rebase origin/main
# resolve conflicts if any
git push --force-with-lease
```

Only force-push your own feature branch, never `main`.

### Review a branch locally before merging

```bash
git fetch origin
git switch --track origin/backend/documents
# run the server and test
git switch main
```

If the local branch already exists, use `git switch backend/documents` and
`git pull` instead.

### Pull a branch the other way (if they fork instead)

```bash
git remote add friend1 https://github.com/FRIEND/DocuChain.git
git fetch friend1
git switch --track friend1/backend/documents
```

A pull request from the fork is still the cleanest way to merge.

## Security rules

- Return `401` when there is no session, `403` for a signed-in user without
  permission.
- Filter every `/api/documents*` query by the authenticated owner (reviewers
  and admins may read according to the contract).
- Check admin roles server-side on every `/api/admin/*` and `/api/explorer/*`
  request.
- Enforce CSRF on `POST`, `PATCH`, `PUT` and `DELETE`.
- Recompute SHA-256 on the server; never trust a client-supplied fingerprint.
- Validate uploads by size, content type and magic bytes.
- Keep the audit log append-only; the API must never accept or delete entries.
- Never commit `.env`, keys, the database or uploaded media.
- Use HTTPS in production and `HttpOnly`, `Secure`, `SameSite=Lax` cookies.

## Blockchain plan

**Phase 1 (required): local anchor ledger.** Create `Block` and `Anchor`
records when a reviewer approves a document. Generate a deterministic block
height and transaction hash. The explorer reads these tables. This is enough
for the full UI and avoids wallet/gas/testnet failures.

**Phase 2 (optional): Polygon Amoy.** Add `web3.py`, a funded testnet wallet
and an anchor contract. Keep the private key in `.env`, anchor in a background
task with retries, and never block the review request on the chain. If the
chain is unavailable, keep the document verified locally and mark the anchor
as pending.

## Suggested milestones

| When | Accounts & Auth | Person B | Person C |
| --- | --- | --- | --- |
| Days 1–2 | Django scaffold, settings, database, health check, `/api/me` | Document model + upload/list skeleton | Audit model + `log_event()` + explorer read-only skeleton |
| Week 1 | Auth, profile, avatar, password, permissions | Upload, list, detail, stats, SHA-256 | Admin stats, user list, review queue |
| Week 2 | Integration fixes, contact, tests | Verify, history, notifications, activity | Reports, logs, explorer, reviewer decisions |
| Week 3 | Security pass, seed data, MySQL production settings, deployment | End-to-end document flows | Anchor service + final report checks |

## Kickoff checklist to send the team

1. Accept the GitHub collaborator invite.
2. Install Python 3.12+ and Git.
3. Clone the repo and create the `backend` virtual environment.
4. Read `Frontend/DASHBOARD-API.md` and this file.
5. Create your branch (`backend/core`, `backend/documents` or
   `backend/admin`) and push an empty first commit.
6. Run the server and open `/api/` (DRF browsable API).
7. Post your branch name and what you are starting on in the group chat.
