# Dashboard & upload — backend integration

The dashboard (`pages/dashboard.html`) and upload page (`pages/upload.html`)
are data-driven. They talk to the backend only through `js/api.js`, configured
by `js/config.js`.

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

### `GET /api/documents/stats`

```json
{ "total": 9, "verified": 5, "pending": 3, "shared": 4 }
```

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
- The table keeps its own horizontal scroll on small screens.
