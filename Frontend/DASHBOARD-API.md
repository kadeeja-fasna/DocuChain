# Dashboard, upload, verify & documents — backend integration

The dashboard (`pages/dashboard.html`), upload page (`pages/upload.html`),
verify page (`pages/verify.html`) and document library
(`pages/my-documents.html`) are data-driven. They talk to the backend only
through `js/api.js`, configured by `js/config.js`.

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

While `useMockData` is `true`, the topbar shows a **Demo data** badge and the
console prints a reminder. In production it stays hidden.

## Authentication

Every request is sent with `credentials: "include"` (session cookie).
The dashboard calls `GET /api/me` first:

- `200` → the user is signed in, the dashboard loads.
- `401` / `403` → the browser is redirected to `loginUrl`.
- Network/server error → the page still loads and each panel shows its error
  state.

`POST /api/auth/logout` is called before redirecting to `logoutUrl`.

## API contract

### `GET /api/me`

```json
{ "name": "Asha K", "email": "asha@example.com", "workspace": "Personal" }
```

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

## Security checklist

- Every `/api/documents*` endpoint must filter by the authenticated user.
- Return `401` (not an empty list) when there is no session.
- Set the session cookie `HttpOnly`, `Secure` and `SameSite=Lax`.
- Enable CSRF protection for `POST` endpoints (Django default).
- Never expose storage paths — serve documents through an authorized view.
- Share links should be signed/expiring, not guessable IDs.

## Notes

- The frontend never stores tokens in `localStorage`.
- No demo data is sent to the server; the demo lives only in `js/api.js`.
- Demo uploads are kept in `sessionStorage`, so uploaded files appear on the
  dashboard during the demo session. They are never sent anywhere.
- Demo verification matches the file name (or verification code) against a
  fixed sample list in `js/api.js`; any other file returns `not_found`.
- The dashboard table keeps its own horizontal scroll on small screens. The
  document library turns each row into a stacked card below 700px instead.
