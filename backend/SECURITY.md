# Security checklist — Accounts & Auth

This is the "security pass" item in milestone A5. Development keeps
`DEBUG=True`; production flips it to `False` and the settings in
`config/settings.py` switch on the protections below automatically.

Run this before any demo that is reachable from outside your laptop.

## 1. Secrets and debug

- [ ] `DJANGO_SECRET_KEY` is a long random string, not the value from
      `.env.example`. Generate one:

      ```powershell
      python -c "import secrets; print(secrets.token_urlsafe(64))"
      ```

- [ ] `DJANGO_DEBUG=False`. The server refuses to start if the secret key is
      still a placeholder, so a forgotten secret cannot reach production.
- [ ] `DJANGO_ALLOWED_HOSTS` lists only your real domains, never `*`.
- [ ] `.env` is not committed (already in `backend/.gitignore`; check
      `git check-ignore backend/.env`).
- [ ] The MySQL user is not `root` and has rights only on `docuchain.*`.

## 2. Cookies and transport

- [ ] `SESSION_COOKIE_HTTPONLY=True`, `SameSite=Lax` (already set).
- [ ] With `DEBUG=False`: `SESSION_COOKIE_SECURE` and `CSRF_COOKIE_SECURE`
      turn on, plus `SECURE_SSL_REDIRECT`, HSTS and `X-Forwarded-Proto`
      support.
- [ ] The site is served over HTTPS. `CSRF_COOKIE_HTTPONLY` stays `False`
      because the frontend reads the token in JavaScript.

## 3. Authentication and abuse

- [ ] Every write endpoint enforces CSRF, including the anonymous ones
      (login, register, password-reset, contact call `common.csrf.enforce_csrf`).
- [ ] Login is rate-limited per IP (10 failures / 15 minutes), register 20/hour,
      password-reset 10/hour, contact 5 / 10 minutes.
- [ ] Passwords go through Django's validators: length, common-password,
      numeric and similarity checks.
- [ ] Password reset answers `204` for unknown emails too, so the page cannot
      be used to discover accounts.
- [ ] Login errors are identical for unknown email and wrong password.
- [ ] `role` cannot be changed through `PATCH /api/me`.

## 4. Uploads

- [ ] Avatars are decoded with Pillow (not trusted by extension or content
      type), limited to 2 MB and 8192 px, re-encoded to JPEG with EXIF removed.
- [ ] `MAX_UPLOAD_MB` (10) rejects oversized request bodies with JSON, not an
      HTML error page.
- [ ] Document uploads (Person B) follow the same rule: size check, real content
      check, random filename under `MEDIA_ROOT/documents/<user_id>/`, and served
      only through an authenticated view.

## 5. Authorization

- [ ] Every `/api/documents*` query is filtered by owner (or reviewer/admin
      rights from the contract).
- [ ] Every `/api/admin/*` and `/api/explorer/*` view uses `common.permissions.IsAdmin`.
- [ ] No session returns `401`; a signed-in non-admin gets `403`; unknown ids
      get `404` (see `common/exceptions.py`).
- [ ] The audit log is append-only and never accepts client-supplied rows.

## 6. Before the final demo

```powershell
python manage.py check --deploy
python manage.py test
```

`check --deploy` should report no warnings once `DEBUG=False` and the secret key
are set. Run it with production environment values, not your development `.env`.
