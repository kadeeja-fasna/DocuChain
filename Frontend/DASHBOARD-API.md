# Dashboard, upload, verify & documents — backend integration

The dashboard (`pages/dashboard.html`), upload page (`pages/upload.html`),
verify page (`pages/verify.html`), verification history
(`pages/verification-history.html`), document library
(`pages/my-documents.html`), profile settings (`pages/profile.html`), admin
console (`pages/admin-dashboard.html`), user management
(`pages/user-management.html`), reports and audit logs (`pages/reports.html`)
and blockchain explorer
(`pages/blockchain-explorer.html`) are data-driven. They talk to the backend
only through `js/api.js`, configured by `js/config.js`.

## Going live

1. Open `js/config.js`.
2. Set `useMockData: false`.
3. Point `apiBaseUrl` at the API:
   - same origin (Django serves the site): `/api`
   - separate API host: `https://api.example.com/api`
4. Set `loginUrl` and `logoutUrl` (relative to the page, or absolute).
5. Make sure the backend sends the session cookie and the frontend is served
   over HTTPS.
6. Keep `maxUploadSizeMb` in sync with the backend's upload limit.

While `useMockData` is `true`, every page renders from the built-in sample data
in `js/api.js` and nothing is sent to the backend. Set it to `false` to talk to
the API. The public-facing pages show the same empty/error states either way;
sample data is never written into the HTML.

## Authentication

Every request is sent with `credentials: "include"` (session cookie).
The dashboard calls `GET /api/me` first:

- `200` → the user is signed in, the dashboard loads.
- `401` / `403` → the browser is redirected to `loginUrl`.
- Network/server error → the page still loads and each panel shows its error
  state.

`POST /api/auth/logout` is called before redirecting to `logoutUrl`.

### `POST /api/auth/logout`

No request body. Ends the session and clears the session cookie.

- `204` → signed out; the page then redirects to `logoutUrl`.
- `401` / `403` → treated as already signed out; the redirect still happens.
- Network error → the redirect still happens.

The frontend never blocks sign-out on a failing request.

## API contract

### `GET /api/me`

```json
{
  "name": "Asha K",
  "email": "asha@example.com",
  "workspace": "Personal",
  "role": "Document owner",
  "phone": "+91 98765 43210",
  "location": "Calicut, Kerala",
  "joined_at": "2026-01-14",
  "avatar_url": "https://cdn.example.com/avatars/asha.jpg",
  "notifications": {
    "verification": true,
    "activity": true,
    "product": false
  }
}
```

Only `name`, `email` and `workspace` are required. The profile page treats
`role`, `phone`, `location`, `joined_at`, `avatar_url` and `notifications` as
optional and hides or defaults anything that is missing.

### `PATCH /api/me`

Updates the signed-in user's profile. Send only the fields that changed:

```json
{
  "name": "Asha K",
  "email": "asha@example.com",
  "role": "Document owner",
  "phone": "+91 98765 43210",
  "location": "Calicut, Kerala"
}
```

Notification preferences use the same endpoint:

```json
{ "notifications": { "verification": true, "activity": false, "product": false } }
```

Return the updated user object in the same shape as `GET /api/me`. The
frontend then refreshes the topbar and account summary. Apply the same CSRF
rule as the other write endpoints.

### `POST /api/me/avatar`

`multipart/form-data` with one field, `avatar`, containing a JPG, PNG or WebP
image. The browser accepts up to 2 MB, downsizes the photo to fit 512&times;512
and re-encodes it as JPEG before sending it. Validate the real content type and
size on the server as well. Return the updated user object (including
`avatar_url`) or `{ "avatar_url": "..." }`.

### `DELETE /api/me/avatar`

Removes the signed-in user's photo. Return the updated user object or `204`.
Serve avatars through an authorized or signed URL, not a raw storage path.

### `POST /api/auth/password`

```json
{ "current_password": "old-secret", "new_password": "new-secret" }
```

Return `204` on success. Return `400` when the current password is wrong or the
new password fails the server's password rules. Never log either password, and
rate-limit repeated attempts.

### `GET /api/documents?search=&status=&page=&page_size=`

`status` is `all | verified | pending | rejected`.
Either a paginated object or a plain array:

```json
{
  "items": [
    {
      "id": 12,
      "name": "Degree Certificate.pdf",
      "file_type": "pdf",
      "size": 2516582,
      "status": "verified",
      "category": "education",
      "reference": "DOC-2024-018",
      "uploaded_at": "2026-12-06",
      "detail_url": "/documents/12"
    }
  ],
  "total": 9,
  "page": 1,
  "page_size": 8
}
```

`size` may be bytes (formatted by the frontend) or a ready label via
`size_label`. Status is normalized to `verified | pending | rejected`.
`category` and `reference` are optional; when present they appear under each
document name in the library table. `search` matches the document name, and the
library keeps its search, status and page in the URL (`?search=&status=&page=`)
so a view can be linked or reloaded.

### `GET /api/documents/stats`

```json
{ "total": 9, "verified": 5, "pending": 3, "rejected": 1, "shared": 4 }
```

`rejected` is optional. If it is missing, the frontend derives it as
`total - verified - pending`.

### `GET /api/documents/{id}`

Returns one document for the details view (`pages/document-details.html?id=…`).
The document owner, reviewers and administrators may read it; every other
signed-in user must receive `403`. Unauthenticated callers receive `401`, and an
unknown id receives `404`.

```json
{
  "id": 12,
  "name": "Degree Certificate.pdf",
  "file_type": "pdf",
  "size": 2516582,
  "status": "verified",
  "category": "education",
  "reference": "DOC-2024-018",
  "uploaded_at": "2026-12-06",
  "verified_at": "2026-12-06",
  "checked_at": "2026-12-09T14:32:00Z",
  "fingerprint": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "owner": "A. Rahman",
  "issuer": "University of Calicut",
  "block_number": "1048231",
  "network": "Polygon Amoy",
  "transaction_hash": "0x…",
  "message": "File hash matches the anchored record.",
  "detail_url": "document-details.html?id=12"
}
```

`fingerprint`, `block_number`, `network` and `transaction_hash` may be empty for
a pending or rejected document. The frontend shows a “not anchored yet” state in
that case. If `detail_url` points at a backend-rendered page instead, that view
must enforce the same owner/reviewer/admin rule.

### `POST /api/documents`

`multipart/form-data` — creates a document and queues it for verification.

| Field         | Required | Notes                                                        |
| ------------- | -------- | ------------------------------------------------------------ |
| `file`        | yes      | PDF, PNG or JPG. Max size comes from `maxUploadSizeMb` (10 MB). |
| `title`       | no       | Display name. The frontend falls back to the file name.      |
| `category`    | yes      | `identity`, `education`, `property`, `medical`, `financial`, `legal`, `employment`, `other`. |
| `reference`   | no       | Free-form reference number.                                  |
| `description` | no       | Notes for the verifier, max 500 characters.                  |

Returns the created document in the usual shape, with `status: "pending"`:

```json
{
  "id": 13,
  "name": "Degree Certificate.pdf",
  "file_type": "pdf",
  "size": 2516582,
  "status": "pending",
  "uploaded_at": "2026-12-08",
  "detail_url": "/documents/13"
}
```

The frontend sends the CSRF token from the `csrftoken` cookie in the
`X-CSRFToken` header. The view must enforce CSRF, check the file size and MIME
type again on the server, and never trust `title`/`description` as safe HTML.

### `POST /api/documents/verify`

`multipart/form-data` — compares a file with the stored records and returns a
verification result. The file is not stored.

| Field         | Required | Notes                                                        |
| ------------- | -------- | ------------------------------------------------------------ |
| `file`        | yes      | PDF, PNG or JPG. Max size comes from `maxUploadSizeMb` (10 MB). |
| `reference`   | no       | Verification code, if the user was given one.                |
| `fingerprint` | no       | SHA-256 computed in the browser. The server must recompute it and never trust this value. |

Return `200` with one of four statuses:

```json
{
  "status": "verified",
  "name": "Degree Certificate.pdf",
  "file_type": "pdf",
  "size": 2516582,
  "reference": "DOC-2024-018",
  "category": "education",
  "fingerprint": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "owner": "A. Rahman",
  "issuer": "University of Calicut",
  "uploaded_at": "2026-12-06",
  "verified_at": "2026-12-06",
  "block_number": "1048231",
  "network": "Polygon Amoy",
  "message": "This file matches the record stored on DocuChain.",
  "detail_url": "/documents/12"
}
```

`status` values:

- `verified` — the hash matches an anchored record.
- `pending` — a matching record exists but is still under review.
- `rejected` — a record exists but the hash does not match (possible tampering).
- `not_found` — no matching record. A `404` response is also treated as
  `not_found`, so either shape works.

`owner`, `issuer`, `verified_at`, `block_number`, `network` and `detail_url` are
optional; the UI hides any field that is missing. The same CSRF rule as the
upload endpoint applies.

### `GET /api/notifications`

```json
[
  {
    "id": 1,
    "document_name": "Degree Certificate.pdf",
    "message": "was verified and anchored on-chain.",
    "type": "verified",
    "read": false,
    "created_at": "2026-12-06T10:30:00Z"
  }
]
```

`type` is `verified | pending | shared | rejected`. If `created_at` is sent and
no `time_label` exists, the UI formats a relative time.

### `POST /api/notifications/read`

Marks all notifications read. Return `204`.

### `GET /api/activity`

Same shape as notifications. Shown in the "Verification activity" panel.

### `GET /api/verifications?search=&status=&page=&page_size=&from=&to=`

Returns the signed-in user's verification audit trail (every check run, including
no-match results). `status` is `all | verified | pending | rejected | not_found`.
`from` and `to` are optional ISO datetimes used for date filtering.

```json
{
  "items": [
    {
      "id": "ver-901",
      "name": "Degree Certificate.pdf",
      "file_type": "pdf",
      "reference": "DOC-2024-018",
      "category": "education",
      "status": "verified",
      "owner": "A. Rahman",
      "issuer": "University of Calicut",
      "fingerprint": "9f86d081884c7d659a2feaa0c55ad015...",
      "block_number": "1048231",
      "network": "Polygon Amoy",
      "checked_at": "2026-12-10T09:02:00Z",
      "message": "File hash matches the anchored record.",
      "detail_url": "document-details.html?id=doc-901"
    }
  ],
  "total": 11,
  "page": 1,
  "page_size": 8
}
```

### `GET /api/verifications/stats`

```json
{ "total": 11, "verified": 6, "pending": 3, "rejected": 1, "not_found": 1 }
```

### `GET /api/admin/stats`

The admin console (`pages/admin-dashboard.html`) is only reachable by admin
roles. Every `/api/admin/*` endpoint must return `403` for a signed-in
non-admin user, not just hide the link in the UI.

```json
{
  "users": 128,
  "documents": 1042,
  "pending": 5,
  "verifications": 386,
  "verified_rate": 91,
  "new_users": 34
}
```

`total_users`, `total_documents`, `pending_reviews` and `checks` are accepted as
aliases. `new_users` is the count for the current growth period; `verified_rate`
is a percentage.

### `GET /api/admin/stats/growth`

Sign-ups (or verifications) per period for the growth chart:

```json
{
  "items": [
    { "month": "2026-07", "value": 18 },
    { "month": "2026-08", "value": 26 }
  ]
}
```

`label` and `users` are accepted as aliases for `month` and `value`.

### `GET /api/admin/users?search=&role=&status=&ordering=&page=&page_size=`

Paginated user directory used by the admin overview and the user management
page. `role` and `status` are
`all | member | reviewer | admin` and `all | active | invited | suspended`.
`role=admin` should match administrator-style roles (`admin`, `administrator`,
`owner`, `superadmin`, `staff`). The frontend sends `ordering=-joined_at` and
expects newest accounts first.

```json
{
  "items": [
    {
      "id": 101,
      "name": "Aisha Rahman",
      "email": "aisha.rahman@gmail.com",
      "role": "member",
      "status": "active",
      "documents": 14,
      "joined_at": "2026-11-02",
      "last_active_at": "2026-12-11T08:40:00Z"
    }
  ],
  "total": 128,
  "page": 1,
  "page_size": 6
}
```

`full_name`, `document_count`, `created_at` and `last_seen` are accepted as
aliases. A plain array is also accepted. Return `403` for non-admin callers.

### `PATCH /api/admin/users/{id}`

Updates an account's role and/or status from the user management dialog.

```json
{ "role": "reviewer", "status": "active" }
```

Both fields are optional. `role` is `member | reviewer | admin`; `status` is
`active | invited | suspended`. Return the updated user object using the same
shape as the list endpoint.

- Require an admin role, CSRF protection and a valid session. Return `403` for
  non-admins and `400` for unknown values.
- Record an audit entry with the actor, target account, changed fields, old and
  new values, and a timestamp.
- Refuse to suspend the caller's own account and refuse to remove the last
  remaining administrator (`409` or `400`).
- Return `409` if the account was changed by another admin since it was loaded,
  so the UI can ask the user to reload.
- Admins can keep their existing role variants (for example `owner` or
  `staff`); the dialog only sends `role` when the selection actually changes.

### `GET /api/admin/reviews?status=&page=&page_size=`

The reviewer queue. `status` defaults to `pending`; `risk` is
`standard | elevated | high`.

```json
{
  "items": [
    {
      "id": "rev-4101",
      "name": "Property Deed.pdf",
      "owner": "Rahul Menon",
      "reference": "DOC-2026-118",
      "category": "property",
      "risk": "standard",
      "submitted_at": "2026-12-11T07:20:00Z"
    }
  ],
  "total": 5,
  "page": 1,
  "page_size": 6
}
```

`document_name`, `submitted_by`, `verification_code` and `created_at` are
accepted as aliases. A plain array is also accepted.

### `POST /api/admin/reviews/{id}/decision`

Records a reviewer decision and returns the updated review.

```json
{ "decision": "approved" }
```

`decision` is `approved` or `rejected`. The view must re-check the caller's admin
role, require CSRF, and return `409` if the review was already decided by
someone else.

### `GET /api/admin/activity`

Recent admin/reviewer activity for the activity timeline:

```json
{
  "items": [
    {
      "id": 1,
      "actor": "Fatima Noor",
      "action": "approved a document",
      "target": "Degree Certificate.pdf",
      "type": "review",
      "created_at": "2026-12-11T08:05:00Z"
    }
  ]
}
```

`user`, `message`, `document_name` and `time` are accepted as aliases. A plain
array is also accepted.

### `GET /api/admin/reports/summary?days=30`

Period totals for the reports page. `days` is `7`, `30` or `90` (clamp to
`1..366`). Always return the previous period of the same length so the UI can
show a trend. Return `403` for non-admin callers.

```json
{
  "from": "2026-11-12",
  "to": "2026-12-11",
  "verifications": 312,
  "verified": 286,
  "rejected": 26,
  "pending": 5,
  "approval_rate": 92,
  "documents_uploaded": 141,
  "documents_anchored": 132,
  "active_users": 38,
  "previous": {
    "verifications": 274,
    "approval_rate": 90,
    "documents_uploaded": 128,
    "documents_anchored": 119,
    "active_users": 33
  }
}
```

`period_start` / `period_end`, `total_verifications`, `approved`, `declined`,
`pending_reviews`, `uploaded`, `anchored`, `activeUsers` and
`previous_period` are accepted as aliases. `approval_rate` is a percentage.

### `GET /api/admin/reports/activity?days=30&interval=day`

Verification and document totals per bucket for the activity chart. `interval`
is `day` or `week`; the frontend asks for `week` when the period is 90 days.

```json
{
  "interval": "day",
  "items": [
    { "date": "2026-12-10", "verified": 14, "rejected": 2, "uploaded": 20, "anchored": 13 },
    { "date": "2026-12-11", "verified": 11, "rejected": 1, "uploaded": 15, "anchored": 10 }
  ]
}
```

`day` / `period` / `label`, `approved`, `declined`, `documents_uploaded` and
`documents_anchored` are accepted as aliases. A plain array is also accepted.
The series must stay deterministic within a period so the totals match the
summary endpoint.

### `GET /api/admin/logs?search=&category=&status=&from=&to=&page=&page_size=`

Paginated audit trail, newest first. This is the authoritative record of admin
and reviewer activity, so it must be append-only and server-filtered.

```json
{
  "items": [
    {
      "id": "log-5200",
      "timestamp": "2026-12-11T09:20:00Z",
      "actor": "Fatima Noor",
      "actor_role": "reviewer",
      "action": "verification.verified",
      "action_label": "Verification approved",
      "category": "verification",
      "target": "Degree Certificate.pdf",
      "reference": "DC-EDU-2026-1042",
      "status": "success",
      "ip": "203.0.113.45",
      "description": "The submitted fingerprint matched an anchored document."
    }
  ],
  "total": 84,
  "page": 1,
  "page_size": 8
}
```

| Field | Values |
| --- | --- |
| `category` | `document`, `verification`, `account`, `auth`, `report`, `settings` |
| `status` | `success`, `warning`, `failed` |
| `search` | matches actor, action, action label, category, target, reference, description and IP |
| `from`, `to` | inclusive `YYYY-MM-DD` dates |

`created_at`, `time`, `user_name`, `role`, `event`, `message`,
`document_name`, `document_reference` and `ip_address` are accepted as aliases.
A plain array is also accepted. Every `PATCH /api/admin/users/{id}`, review
decision, export and settings change must write an entry here.

### `GET /api/admin/logs/stats?from=&to=`

Status counts for the log health panel, scoped to the period but not to the
search filters. Entries are counted as `success`, `warning` or `failed`; unknown
statuses are ignored.

```json
{ "total": 84, "success": 61, "warning": 20, "failed": 3 }
```

`entries` and `warnings` / `failures` are accepted as aliases for `total` and
`warning` / `failed`. All report and log endpoints are read-only and must
return `403` to explicit non-admin roles.

### `GET /api/explorer/stats`

Network summary shown at the top of the blockchain explorer. The explorer is
read-only and admin-only; every `/api/explorer/*` endpoint must require a session
and return `403` to explicit non-admin roles. Never return documents that are
still under review.

```json
{
  "block_height": 1048231,
  "transactions": 48213,
  "documents": 1042,
  "avg_block_time": 12.4,
  "chain_id": "docuchain-mainnet",
  "network": "DocuChain Mainnet",
  "consensus": "Proof of Authority",
  "validator": "0x8f3c9b1a2d4e6f0b8a7c5d3e1f9a2b4c6d8e0f2a",
  "latest_block_at": "2026-12-11T09:45:00Z",
  "status": "operational"
}
```

`height`, `total_transactions`, `anchored_documents`, `block_time`,
`network_name`, `consensus_algorithm`, `validator_address` and `latestBlockAt`
are accepted as aliases. `avg_block_time` is in seconds. `status` is
`operational | degraded | offline` (unknown values are shown as operational).

### `GET /api/explorer/blocks?page=&page_size=`

Paginated list of the newest blocks first. A plain array is also accepted.

```json
{
  "items": [
    {
      "height": 1048231,
      "hash": "0x7f8c...b21e",
      "timestamp": "2026-12-11T09:45:00Z",
      "transactions": 18,
      "size": 18432,
      "proposer": "0x8f3c9b1a2d4e6f0b8a7c5d3e1f9a2b4c6d8e0f2a",
      "gas_used": 393000,
      "previous_hash": "0x4a90...ff02",
      "anchors": [
        {
          "id": "anchor-1",
          "name": "Degree Certificate.pdf",
          "owner": "Aisha Rahman",
          "category": "education",
          "reference": "DC-EDU-2026-1042",
          "fingerprint": "9f86d081884c7d659a2feaa0c55ad015...",
          "tx_hash": "0x51b9...83cd",
          "block_height": 1048231,
          "anchored_at": "2026-12-11T09:44:58Z",
          "status": "anchored"
        }
      ]
    }
  ],
  "total": 24,
  "page": 1,
  "page_size": 6
}
```

`block_number`, `block_hash`, `created_at`, `tx_count`, `size_label`,
`validator`, `gasUsed` and `parent_hash` are accepted as aliases. `size` may be
bytes (formatted by the frontend) or a ready label through `size_label`. The
anchored documents may be sent as `anchors` or `documents`; an array in
`transactions` is also treated as the document list, with its length used as the
transaction count.

### `GET /api/explorer/blocks/{height-or-hash}`

Returns one block in the same shape as a list item, including its `anchors`
array. Height is numeric (`1048231`); a hash may be sent with or without `0x`.
Return `404` when the block is unknown.

### `GET /api/explorer/anchors?search=&page=&page_size=`

Recently anchored documents, newest first. `search` matches the document name,
owner or reference. A plain array is also accepted.

```json
{
  "items": [
    {
      "id": "anchor-1",
      "name": "Degree Certificate.pdf",
      "owner": "Aisha Rahman",
      "category": "education",
      "reference": "DC-EDU-2026-1042",
      "fingerprint": "9f86d081884c7d659a2feaa0c55ad015...",
      "tx_hash": "0x51b9...83cd",
      "block_height": 1048231,
      "anchored_at": "2026-12-11T09:44:58Z",
      "status": "anchored"
    }
  ],
  "total": 12,
  "page": 1,
  "page_size": 6
}
```

`document_name`, `owner_name`, `submitted_by`, `verification_code`,
`document_reference`, `sha256`, `hash`, `transaction_hash`, `block_number`,
`created_at` and `timestamp` are accepted as aliases. `fingerprint` must be the
64-character SHA-256 digest that was anchored; treat it as case-insensitive.
`status` is normally `anchored`; `pending` and `revoked` are rendered as amber
and red badges.

### `GET /api/explorer/search?q=`

Universal chain search. `q` may be a block height, a 64-character block or
transaction hash, a document reference, a SHA-256 fingerprint or a 40-character
wallet address. Return exactly one result:

```json
{ "type": "block", "block": { "height": 1048231, "...": "..." } }
```

```json
{ "type": "transaction", "transaction": { "hash": "0x51b9...", "block_height": 1048231, "timestamp": "2026-12-11T09:44:58Z", "status": "confirmed", "from": "0x8f3c...", "to": "0xa71d...", "method": "anchorDocument(bytes32,string)", "document": { "name": "Degree Certificate.pdf", "reference": "DC-EDU-2026-1042", "...": "..." } } }
```

```json
{ "type": "document", "document": { "name": "Degree Certificate.pdf", "reference": "DC-EDU-2026-1042", "...": "..." } }
```

```json
{ "type": "address", "address": { "address": "0x8f3c...", "balance": "12,480.55 DOC", "transactions": 48213, "documents": 1042, "first_seen": "2024-01-12", "role": "Validator" } }
```

Return `404` when nothing matches; the frontend shows a "no results" note.
Results may also be wrapped as `{ "result": ... }` or `{ "item": ... }`. The
search endpoint must be rate-limited, must not allow wildcard scans, and must
never reveal documents the caller is not allowed to see.

## Security checklist

- Every `/api/documents*` endpoint must filter by the authenticated user.
- Every `/api/admin/*` and `/api/explorer/*` endpoint must check the caller's
  role server-side and return `403` to non-admins. The client-side role guard and
  the hidden sidebar link are convenience only.
- Explorer endpoints are read-only: do not expose draft, rejected or private
  documents, and never accept a client-supplied fingerprint as proof. Recompute
  hashes server-side when verifying.
- Report and audit-log endpoints are read-only on the client. The server must
  write log entries itself, never accept a client-supplied entry, and never let
  an admin edit or delete history.
- Return `401` (not an empty list) when there is no session.
- Set the session cookie `HttpOnly`, `Secure` and `SameSite=Lax`.
- Enable CSRF protection for `POST`, `PATCH` and `PUT` endpoints (Django default).
- Profile updates must ignore any `workspace` or role change the user is not
  allowed to make; validate `email` uniqueness and password strength server-side.
- Never log request bodies for `POST /api/auth/password`.
- Validate avatar uploads server-side (magic bytes, JPG/PNG/WebP only, max 2 MB)
  and strip image metadata before storing.
- Never expose storage paths — serve documents through an authorized view.
- Share links should be signed/expiring, not guessable IDs.

## Notes

- The frontend never stores tokens in `localStorage`.
- No demo data is sent to the server; the demo lives only in `js/api.js`.
- Demo uploads are kept in `sessionStorage`, so uploaded files appear on the
  dashboard during the demo session. They are never sent anywhere.
- Demo verification matches the file name (or verification code) against a
  fixed sample list in `js/api.js`; any other file returns `not_found`.
- Profile edits, notification preferences and the demo avatar are kept in
  `sessionStorage` (`docuchain.mockUser`) during the demo. Password changes are
  not simulated against a server.
- Admin review decisions made in the demo are kept in
  `sessionStorage` (`docuchain.mockAdminDecisions`), so an approved item stays
  out of the queue until the tab is closed.
- The "Admin overview" link appears in the dashboard sidebar for admin roles,
  and while the role is still unknown in demo mode, so the console can be
  previewed. The admin page repeats the role check and shows an
  access-restricted state for members and other non-admin roles.
- The blockchain explorer is read-only. Its sample blocks, anchored documents
  and network summary are generated deterministically in `js/api.js`; the page
  never writes to the backend and keeps the search query and page numbers in
  the URL (`?q=&bpage=&apage=`).
- The dashboard table keeps its own horizontal scroll on small screens. The
  document library turns each row into a stacked card below 700px instead.
