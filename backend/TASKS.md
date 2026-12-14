# DocuChain backend — task board

One file so everybody can see the whole plan. Tick a box when the task is
merged into `main`, not when it is written.

- **Accounts & Auth** → `config/`, `common/`, `accounts/` — full guide in [`ACCOUNTS-AUTH-SETUP.md`](ACCOUNTS-AUTH-SETUP.md)
- **Person B** → `documents/`, `verifications/`, `notifications/`
- **Person C** → `audit/`, `adminpanel/`, `reports/`, `explorer/`, `blockchain/`

Rules:

1. Only edit the app folders you own. URL routes live in your own `urls.py`
   (already included under `/api/`); changes to `config/` go through
   Accounts & Auth.
2. Never change a request/response shape without updating
   `Frontend/DASHBOARD-API.md` and the frontend in the same PR.
3. One branch per person: `backend/core-auth`, `backend/documents`,
   `backend/admin-explorer`. Open a PR into `main`; do not push to `main`.
4. Every task needs a "Done when" check that actually runs.

---

## Order of work

```text
Week 1   Accounts & Auth: project + User model + /api/me + logout
         Person B:        Document model, list, upload, detail
         Person C:        AuditLog + log_event()

Week 2   Accounts & Auth: profile, avatar, password, login/register/contact
         Person B:        verify, verification history, notifications, stats
         Person C:        admin stats, users, review queue, reports

Week 3   Accounts & Auth: permissions, seed data, security pass
         Person B:        activity feed, duplicate detection, detail polish
         Person C:        audit log screens, explorer, blockchain anchors
```

Person B and C can write models and views before Accounts & Auth finishes,
but they can only **run** them after the `accounts.User` model and
`AUTH_USER_MODEL` are merged to `main`.

---

## Accounts & Auth — foundation, login and shared pieces

### Milestone A1: the project runs (do this first)

- [x] Python 3.12 and MySQL 8 installed
- [x] `docuchain` database + `docuchain_user` created in MySQL
- [x] Django project + ten apps present in `backend/` (already committed)
- [x] `INSTALLED_APPS`, MySQL `DATABASES`, CORS, CSRF, `MEDIA_ROOT` checked in
      `config/settings.py`
- [x] `accounts.User(AbstractUser)` with `role`, `workspace`, `phone`,
      `location`, `avatar`, `notify_*` + registered in `accounts/admin.py`
- [x] `python manage.py migrate` creates the tables in MySQL
- [x] `python manage.py createsuperuser` works, role set to `admin`

**Done when:** `python manage.py runserver` starts and MySQL Workbench shows
`accounts_user`, `django_session` and `auth_group` inside `docuchain`.

### Milestone A2: first endpoints

- [x] `GET /api/health` → `{"status": "ok"}`
- [x] `GET /api/me` → user JSON matching `DASHBOARD-API.md` (401 when signed out)
- [x] `POST /api/auth/logout` → `204`, session row deleted, cookie cleared
- [x] Pull request opened and merged into `main`

**Done when:** signed in, `/api/me` returns 200; after logout it returns 401;
`SELECT COUNT(*) FROM django_session` drops back to 0.

### Milestone A3: profile

- [x] `PATCH /api/me` — update name, email, workspace, phone, location,
      notification switches; ignore unknown fields
- [x] `POST /api/me/avatar` — image upload (JPG/PNG/WebP, max 2 MB, real
      content checked with Pillow), replaces the old file
- [x] `DELETE /api/me/avatar` — removes the file and the field
- [x] `POST /api/auth/password` — check old password, validate new one, keep
      the user signed in
- [x] Tests in `accounts/tests.py` (`python manage.py test accounts`)

**Done when:** profile page saves and reloads; a 12 MB avatar is rejected with a
readable error; wrong old password returns 400, not 500.

### Milestone A4: login, register, reset, contact

- [x] `POST /api/auth/login` — session login, CSRF enforced, bad password → 400
- [x] `POST /api/auth/register` — creates `member` users, unique email, hashed password
- [x] `POST /api/auth/password-reset` — accepts email, always answers the same
      (no account enumeration)
- [x] `POST /api/contact` — validates and stores the message
- [x] Rate-limit login and register attempts

**Done when:** login page signs in against the real API with `useMockData:false`,
and logout from the dashboard behaves normally.

### Milestone A5: shared pieces everyone needs

- [x] `common/permissions.py`: `IsAdmin`, `IsOwnerOrReviewer`
- [x] `common/pagination.py` and the shared JSON error shape documented in
      `DASHBOARD-API.md` (401 / 403 / 404)
- [x] `common/seed.py` management command with demo users, documents, logs
- [x] Security pass: `DEBUG=False` checklist, secure cookies, upload limits

**Done when:** B and C can import the permissions, and `seed` fills a fresh
database in one command.

---

## Person B — documents, upload, verify, history

### Milestone B1: models (can start before A merges)

- [ ] `documents.Document` — owner FK, title, category, file, `sha256`,
      size, status (`pending | verified | rejected`), anchor fields, timestamps
- [ ] `verifications.VerificationRecord` — document FK, verifier, method,
      result, notes, timestamp
- [ ] `notifications.Notification` — user FK, type, message, read flag
- [ ] `notifications.Activity` — user FK, action, target, timestamp
- [ ] Migrations written and reviewed; do not merge before A1 is on `main`

**Done when:** `makemigrations` runs cleanly on top of A1 and the tables appear
in MySQL.

### Milestone B2: read endpoints

- [ ] `GET /api/documents` — only the signed-in user's documents, newest first
- [ ] `GET /api/documents/{id}` — owner, reviewer or admin may open it; others
      get 403; unknown id gets 404
- [ ] `GET /api/documents/stats` — total, verified, pending, rejected
- [ ] `GET /api/verifications` and `GET /api/verifications/stats`
- [ ] `GET /api/notifications`, `POST /api/notifications/read`
- [ ] `GET /api/activity`

**Done when:** `my-documents.html` and `document-details.html` render real data
with `useMockData:false`, and another user's document returns 403.

### Milestone B3: upload

- [ ] `POST /api/documents` — multipart upload, type/size limits, one file per request
- [ ] Compute SHA-256 on the server; never trust a client fingerprint
- [ ] Duplicate detection: same hash for the same owner → existing record
- [ ] Store the file under `MEDIA_ROOT/documents/<user_id>/`, random filename
- [ ] Return the created document in the `GET /api/documents/{id}` shape
- [ ] Write an `Activity` row on upload

**Done when:** uploading the same PDF twice reports a duplicate; a `.exe` and a
12 MB file are both rejected; the stored file cannot be fetched without auth.

### Milestone B4: verify

- [ ] `POST /api/documents/verify` — accepts a file, hashes it, matches against
      the owner's documents, returns `verified` / `not_found` / `mismatch`
- [ ] Create a `VerificationRecord` and a `Notification` per verification
- [ ] Keep the endpoint read-only: verifying must never change a document's status

**Done when:** `verify.html` shows the verified state for a real upload and the
not-found state for an unknown file.

### Milestone B5: library and history screens

- [ ] Owner filter and empty states match the frontend expectations
- [ ] `verification-history.html` shows records with document title and date
- [ ] Notifications mark-as-read updates the badge count

**Done when:** no frontend page needs mock data anymore.

---

## Person C — admin, reports, audit, explorer

### Milestone C1: audit log (needed by A and B early)

- [x] `audit.AuditLog` — actor FK, action, category, status, target,
      reference, description, JSON metadata, timestamp; **no update or delete
      endpoint**
- [x] `audit.models.log_event(actor, action, ...)` — one small function A and
      B call; never raises on a logging failure
- [x] Register the model read-only in Django admin

**Done:** wired into uploads, edits, trash/restore/purge, shares, downloads,
verifications, sign-in/out, registration and review decisions.

### Milestone C2: admin dashboard

- [x] `GET /api/admin/stats` and `GET /api/admin/stats/growth`
- [x] `GET /api/admin/users` (search, role filter, pagination)
- [x] `PATCH /api/admin/users/{id}` — change role or status; admins only
- [x] `GET /api/admin/activity`
- [x] Every admin endpoint returns 403 for non-admins

**Done:** `admin-dashboard.html` and `user-management.html` load real data,
and a `member` account gets 403.

### Milestone C3: review queue

- [x] Review state lives on `documents.Document`
      (`pending | verified | rejected`) plus `verifications.VerificationRecord`;
      no separate `Review` table was needed
- [x] `GET /api/admin/reviews` — pending items first
- [x] `POST /api/admin/reviews/{id}/decision` — `approved` / `rejected`, updates
      the document through `blockchain.services.approve_document` /
      `reject_document`, writes `log_event` and a notification for the owner
- [x] Admin-only, matching the admin-only review pages (a `member` gets 403)

**Done:** approving a pending document flips its status on the owner's
details page, anchors it and notifies the owner.

### Milestone C4: reports and logs

- [x] `GET /api/admin/reports/summary`, `GET /api/admin/reports/activity`
- [x] `GET /api/admin/logs` (filters: category, status, actor, date)
- [x] `GET /api/admin/logs/stats`
- [x] `reports.html` renders charts from those endpoints with no mock data

**Done:** reports show numbers that match the database, and log filters
narrow the result correctly.

### Milestone C5: explorer and anchors

- [x] `blockchain.Block` / `Anchor` persisted in MySQL: genesis block,
      SHA-256 linked hashes, `chain_is_valid()` tamper check
- [x] Anchor a document on approval; anchor status `pending | anchored | failed`
- [x] `GET /api/explorer/stats`, `/blocks`, `/blocks/{height-or-hash}`,
      `/anchors`, `/search`
- [x] The decision writes the block synchronously instead of using a retry
      queue: a ledger failure surfaces as an error, so a document can never
      look verified without its anchor

**Done when:** `blockchain-explorer.html` lists the blocks created by real
approvals.

---

## Everyone: before the final demo

- [x] `useMockData: false` and `mockAdminData: false` in `Frontend/js/config.js`
- [x] `GET /api/health` is green and the seed command rebuilds demo data
- [ ] No secret, `.env`, `db.sqlite3` or uploaded file in Git history
- [ ] 401 / 403 / 404 pages behave as described in `DASHBOARD-API.md`
- [ ] One happy-path demo per person, run end to end on a fresh database
