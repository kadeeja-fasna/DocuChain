# Accounts & Auth — Django + MySQL setup guide

The Django project is **already in the repo**. Do not run `django-admin
startproject` and do not paste code from this file — the files exist. Your job
is to install MySQL, connect it, create the tables and prove the three
endpoints work.

**Goal:** a running API on `http://127.0.0.1:8000/` with:

- MySQL connected
- `accounts.User` created
- `GET /api/health` → `{"status": "ok"}`
- `GET /api/me` → the signed-in user as JSON
- `POST /api/auth/logout` → ends the session (the frontend "Sign out" button)

Do the steps in order. Stop and check at every checkpoint.

---

## 0. What is already in `backend/`

| Path | Contents |
| --- | --- |
| `manage.py` | Django entry point |
| `config/` | `settings.py` (MySQL, CORS, CSRF), `urls.py`, `wsgi.py`, `asgi.py` |
| `config/__init__.py` | PyMySQL driver setup |
| `accounts/` | `User` model, serializer, admin, `me` + logout views, first migration |
| `common/` | `/api/health` and shared permissions |
| `documents/`, `verifications/`, `notifications/` | empty apps for Person B |
| `audit/`, `adminpanel/`, `reports/`, `explorer/`, `blockchain/` | empty apps for Person C |
| `requirements.txt`, `.env.example` | dependencies and settings template |

`INSTALLED_APPS`, `AUTH_USER_MODEL = "accounts.User"` and the MySQL `DATABASES`
block are already set. You only edit `.env`.

> **Driver note:** the repo uses `PyMySQL`, because this PC's Application
> Control policy blocks `mysqlclient`'s compiled DLL. That is already wired up;
> just install `requirements.txt`.

---

## 1. Python

Already installed on this PC: **Python 3.12.10** (user install), with
`backend/.venv` created.

On another machine: install Python 3.12 from
<https://www.python.org/downloads/windows/>, tick **Add python.exe to PATH**.

Check:

```powershell
python --version
```

---

## 2. Install MySQL

1. Open <https://dev.mysql.com/downloads/installer/>
2. Download **MySQL Installer for Windows** (the web installer is fine).
3. Run it → **Custom**.
4. Add **MySQL Server 8.x** and **MySQL Workbench 8.x** → Next → Execute.
5. Configuration:
   - Type and Networking → **Development Computer**, Port **3306**
   - Authentication → **Use Strong Password Encryption**
   - **Root password** → choose one and remember it
   - Windows Service → **MySQL80**, tick **Start at startup**
6. Execute → Finish.

Check: `Win+R` → `services.msc` → **MySQL80** is **Running**.

> **This PC uses the ZIP install, not the service.** MySQL lives in
> `C:\Users\12345\mysql` (`server\`, `data\`, `my.ini`) and does **not** start
> automatically after a reboot. Before running the API, double-click:
>
> ```
> C:\mysql\start-mysql.bat
> ```
>
> The root password is in `C:\mysql\ROOT-PASSWORD.txt`. Django never uses root.

> XAMPP/WAMP ship MariaDB, not MySQL. Use the official installer so the whole
> team runs the same database.

---

## 3. Create the database and user

Open **MySQL Workbench** → local connection (`127.0.0.1:3306`) → root password
→ paste and run (⚡):

```sql
CREATE DATABASE docuchain CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'docuchain_user'@'localhost' IDENTIFIED BY 'ChangeThis@2026';
CREATE USER 'docuchain_user'@'127.0.0.1' IDENTIFIED BY 'ChangeThis@2026';

GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'localhost';
GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'127.0.0.1';

-- Needed by `python manage.py test`, which builds a throwaway
-- test_docuchain database and drops it again.
GRANT ALL PRIVILEGES ON test_docuchain.* TO 'docuchain_user'@'localhost';
GRANT ALL PRIVILEGES ON test_docuchain.* TO 'docuchain_user'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Check:

```sql
SHOW DATABASES;
```

`docuchain` must appear. Replace `ChangeThis@2026` with your own password and
use the **same** one in step 4.

---

## 4. Environment file

From the repository root:

```powershell
cd backend
copy .env.example .env
notepad .env
```

`DB_PASSWORD` must match step 3:

```env
DJANGO_SECRET_KEY=replace-with-a-long-random-string
DJANGO_DEBUG=True
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1

DB_NAME=docuchain
DB_USER=docuchain_user
DB_PASSWORD=ChangeThis@2026
DB_HOST=127.0.0.1
DB_PORT=3306
```

`.env` is git-ignored. Never commit it.

---

## 5. Virtual environment and packages

```powershell
cd C:\Users\12345\Desktop\DocuChain\backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell blocks the activate script:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
.\.venv\Scripts\Activate.ps1
```

Expected prompt: starts with `(.venv)`. On a fresh machine create the venv
first with `python -m venv .venv`.

Check the database connection:

```powershell
python manage.py check --database default
```

Expected: `System check identified no issues`. A `2003` or `1045` error here
means MySQL is not running or the password is wrong — fix that before going on.

---

## 6. Create the tables

```powershell
python manage.py migrate
```

The `accounts` migration already exists (`accounts/migrations/0001_initial.py`),
so do **not** run `makemigrations`.

Check in Workbench:

```sql
USE docuchain;
SHOW TABLES;
```

Expected: `accounts_user`, `django_session`, `django_migrations`, `auth_group`,
`django_admin_log`, …

Create your login:

```powershell
python manage.py createsuperuser
```

---

## 7. Run and test

```powershell
python manage.py runserver
```

Or, on Windows, double-click `backend\run-api.bat` — it does the same thing.

Keep the window open.

| Check | Expected |
| --- | --- |
| <http://127.0.0.1:8000/> | the DocuChain home page (served from `Frontend/`) |
| <http://127.0.0.1:8000/pages/login.html> | the login page; signing in works |
| <http://127.0.0.1:8000/api/health> | `{"status": "ok"}` |
| <http://127.0.0.1:8000/admin/> | login page, superuser works |
| <http://127.0.0.1:8000/api/me> while logged into `/admin/` | your user JSON |
| <http://127.0.0.1:8000/api/me> in a private window | `401` |

Run the automated tests (MySQL must be running):

```powershell
python manage.py test -v 2
```

Expected: `Ran 48 tests ... OK`. They cover `/api/me`, `PATCH /api/me`,
avatar upload/replace/delete, the 2 MB limit, password change, login, register,
password reset, contact, rate limits, the shared permissions, the seed command,
CSRF and logout. The suite creates a temporary `test_docuchain` database, which
is why step 3 grants on that name too.

Demo data in one command (optional):

```powershell
python manage.py seed            # admin / reviewer / asha / rahul, password Demo@2026
```

Now make yourself an admin: `/admin/` → **Users** → your user → **Role =
Admin** → Save.

Test sign-out from the same browser while on `/admin/`, then reload
`/api/me` in a private window — it must be `401` again, and in MySQL:

```sql
SELECT COUNT(*) FROM django_session;
```

The old session row is gone.

---

## 8. Save and push

Stop the server with `Ctrl+C`.

```powershell
cd C:\Users\12345\Desktop\DocuChain
git status
git add backend
git commit -m "Scaffold Django backend with MySQL, health, me and logout endpoints"
git push -u origin backend/core-auth
```

Open a pull request `backend/core-auth` → `main` on GitHub and merge it.

---

## Troubleshooting

| Message | Cause | Fix |
| --- | --- | --- |
| `DLL load failed while importing _mysql` | `mysqlclient` DLL blocked by Windows Application Control | `pip uninstall -y mysqlclient`, then `pip install -r requirements.txt` (PyMySQL) |
| `Can't connect to MySQL server on '127.0.0.1'` (`2003`) | MySQL not running | Double-click `C:\mysql\start-mysql.bat` (the ZIP install is not a Windows service) |
| `Access denied for user 'docuchain_user'@'localhost'` (`1045`) | Wrong password, or user missing for that host | Re-run step 3; create the user for both `localhost` and `127.0.0.1` |
| `Unknown database 'docuchain'` (`1049`) | `CREATE DATABASE` never ran | Re-run step 3 |
| `RuntimeWarning: ... checking a consistent migration history` | MySQL was down while a command ran | Start MySQL, run `python manage.py migrate` |
| `Got an error creating the test database: (1044, "Access denied ... 'test_docuchain'")` | the user cannot create the test database | Run the two `GRANT ... ON test_docuchain.*` lines from step 3 |
| `CSRF Failed: CSRF token missing` (403) | write request sent without `X-CSRFToken` | `GET /api/me` first, then send the `csrftoken` cookie value in `X-CSRFToken` (the frontend already does) |
| `python` opens Microsoft Store | PATH not refreshed | Close and reopen PowerShell |
| `AUTH_USER_MODEL` migration error | Migrated before `accounts.User` existed | Drop and recreate `docuchain`, then `migrate` |

---

## After this milestone

Next tasks for Accounts & Auth, in order (see `TASKS.md`):

1. ~~`PATCH /api/me`, avatar upload/remove, `POST /api/auth/password`~~ (A3 done)
2. ~~Login / register / password-reset / contact endpoints~~ (A4 done)
3. ~~Shared permissions, pagination, seed command~~ (A5 mostly done)
4. Security-pass checklist for `DEBUG=False` (A5, last item)

Do not change a response shape without updating `Frontend/DASHBOARD-API.md`.
