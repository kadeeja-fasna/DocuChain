# Person A — Django + MySQL setup guide

This is the complete first milestone for Person A (core, accounts and auth).

**Goal:** a running Django API on `http://127.0.0.1:8000/` with:

- MySQL connected
- a custom `accounts.User` model
- `GET /api/health` returning `{"status": "ok"}`
- `GET /api/me` returning the signed-in user as JSON
- `POST /api/auth/logout` ending the session (the frontend "Sign out" button)

Do the steps in order. Stop and test at every checkpoint.

---

## 1. Install Python

1. Open <https://www.python.org/downloads/windows/>
2. Download **Python 3.12.x — Windows installer (64-bit)**.
3. Run the installer.
4. Tick **Add python.exe to PATH**.
5. Click **Install Now**.
6. Close and reopen PowerShell.

Check:

```powershell
python --version
python -m pip --version
```

---

## 2. Install MySQL

1. Open <https://dev.mysql.com/downloads/installer/>
2. Download **MySQL Installer for Windows**.
3. Run it and choose **Developer Default** or **Custom** with:
   - MySQL Server 8.x
   - MySQL Workbench
4. In the server configuration:
   - Config Type: **Development Computer**
   - Port: **3306**
   - Authentication: **Use Strong Password Encryption**
   - Set a **root password** and remember it
   - Windows Service: **MySQL80**, start at startup
5. Finish the installer and open **MySQL Workbench**.

> XAMPP/WAMP usually ship MariaDB, not MySQL. Use the official MySQL
> Installer so the team has the same database.

### Create the database and user

In MySQL Workbench, open the local connection (`127.0.0.1:3306`, user
`root`, your root password), then run:

```sql
CREATE DATABASE docuchain CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'docuchain_user'@'localhost' IDENTIFIED BY 'ChangeThis@2026';
CREATE USER 'docuchain_user'@'127.0.0.1' IDENTIFIED BY 'ChangeThis@2026';

GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'localhost';
GRANT ALL PRIVILEGES ON docuchain.* TO 'docuchain_user'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Replace `ChangeThis@2026` with your own strong password and use the same
password in `.env` later.

Check the database exists:

```sql
SHOW DATABASES;
```

---

## 3. Create your branch and Python environment

From the repository root:

```powershell
cd C:\Users\12345\Desktop\DocuChain
git switch main
git pull origin main
git switch -c backend/core-auth
cd backend
```

Create and activate a virtual environment:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks scripts:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
.\.venv\Scripts\Activate.ps1
```

Install the packages:

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Copy the environment file:

```powershell
copy .env.example .env
```

Open `backend/.env` and set `DB_PASSWORD` to the password you used above:

```env
DB_NAME=docuchain
DB_USER=docuchain_user
DB_PASSWORD=ChangeThis@2026
DB_HOST=127.0.0.1
DB_PORT=3306
```

> `mysqlclient` normally installs from a prebuilt wheel on Windows. If pip
> fails to build it, install `PyMySQL` instead:
>
> ```powershell
> pip install PyMySQL
> ```
>
> Then create `backend/config/__init__.py` with:
>
> ```python
> import pymysql
> pymysql.install_as_MySQLdb()
> ```
>
> Do not use both drivers.

---

## 4. Create the Django project and apps

Still inside `backend`:

```powershell
python -m django startproject config .
python manage.py startapp accounts
python manage.py startapp common
python manage.py startapp documents
python manage.py startapp verifications
python manage.py startapp notifications
python manage.py startapp audit
python manage.py startapp adminpanel
python manage.py startapp reports
python manage.py startapp explorer
python manage.py startapp blockchain
```

> The `.` in `startproject config .` is important. It puts `manage.py`
> directly inside `backend/`.

Your folder now contains `manage.py`, `config/` and the ten app folders.

---

## 5. Configure `config/settings.py`

### 5.1 Imports and `.env`

At the top, use:

```python
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
```

### 5.2 Secret key, debug and hosts

Replace the generated values with:

```python
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "django-insecure-change-me")
DEBUG = os.getenv("DJANGO_DEBUG", "True").lower() == "true"
ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if host.strip()
]
```

### 5.3 MySQL database

Replace the generated `DATABASES` block with:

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

### 5.4 Installed apps

Replace `INSTALLED_APPS` with:

```python
INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    "rest_framework",
    "corsheaders",

    "accounts",
    "common",
    "documents",
    "verifications",
    "notifications",
    "audit",
    "adminpanel",
    "reports",
    "explorer",
    "blockchain",
]
```

### 5.5 Middleware

Add the CORS middleware immediately after `SecurityMiddleware`:

```python
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    # keep the generated entries below this line
]
```

### 5.6 Bottom settings

At the bottom of `settings.py`, add:

```python
AUTH_USER_MODEL = "accounts.User"

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
}

# Only needed if the frontend runs on a separate dev server later.
CORS_ALLOWED_ORIGINS = [
    "http://localhost:5500",
    "http://127.0.0.1:5500",
]
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = [
    "http://localhost:5500",
    "http://127.0.0.1:5500",
]
```

> `AUTH_USER_MODEL` must be set **before** the first `migrate`. If you already
> migrated, drop and recreate the `docuchain` database before continuing.

---

## 6. Create the custom user model

Replace `accounts/models.py` with:

```python
from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    class Role(models.TextChoices):
        MEMBER = "member", "Member"
        REVIEWER = "reviewer", "Reviewer"
        ADMIN = "admin", "Admin"

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.MEMBER,
    )
    workspace = models.CharField(max_length=120, default="Personal workspace")
    phone = models.CharField(max_length=30, blank=True)
    location = models.CharField(max_length=120, blank=True)
    avatar = models.ImageField(upload_to="avatars/", blank=True, null=True)

    notify_verification = models.BooleanField(default=True)
    notify_activity = models.BooleanField(default=True)
    notify_product = models.BooleanField(default=False)

    @property
    def is_reviewer(self):
        return self.role in {self.Role.REVIEWER, self.Role.ADMIN}

    @property
    def is_admin_role(self):
        return self.role == self.Role.ADMIN
```

Replace `accounts/admin.py` with:

```python
from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (
        (
            "DocuChain",
            {"fields": ("role", "workspace", "phone", "location", "avatar")},
        ),
    )
    list_display = ("username", "email", "role", "workspace", "is_staff")
    list_filter = UserAdmin.list_filter + ("role",)
```

Create the tables:

```powershell
python manage.py makemigrations accounts
python manage.py migrate
```

Check MySQL Workbench:

```sql
USE docuchain;
SHOW TABLES;
```

You should see `accounts_user`, `auth_group`, `django_migrations` and other
Django tables.

Create the superuser:

```powershell
python manage.py createsuperuser
```

Then make that account an admin role. Either:

- open `http://127.0.0.1:8000/admin/`, edit the user, set **Role = Admin**, or
- run:

```powershell
python manage.py shell
```

```python
from accounts.models import User
user = User.objects.get(username="YOUR_USERNAME")
user.role = "admin"
user.save()
exit()
```

---

## 7. Add the first endpoints

### `common/views.py`

```python
from django.http import JsonResponse


def health(request):
    return JsonResponse({"status": "ok"})
```

### `accounts/serializers.py`

```python
from rest_framework import serializers

from .models import User


class UserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    joined_at = serializers.DateTimeField(source="date_joined", read_only=True)
    avatar_url = serializers.SerializerMethodField()
    notifications = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "name",
            "email",
            "workspace",
            "role",
            "phone",
            "location",
            "joined_at",
            "avatar_url",
            "notifications",
        ]

    def get_name(self, obj):
        return obj.get_full_name() or obj.username

    def get_avatar_url(self, obj):
        if not obj.avatar:
            return ""
        request = self.context.get("request")
        url = obj.avatar.url
        return request.build_absolute_uri(url) if request else url

    def get_notifications(self, obj):
        return {
            "verification": obj.notify_verification,
            "activity": obj.notify_activity,
            "product": obj.notify_product,
        }
```

### `accounts/views.py`

```python
from django.contrib.auth import logout as django_logout
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .serializers import UserSerializer


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me(request):
    serializer = UserSerializer(request.user, context={"request": request})
    return Response(serializer.data)


@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    django_logout(request)
    return Response(status=204)
```

`django_logout()` deletes the session from the database and clears the session
cookie. Calling it twice, or without a session, is safe — so this endpoint
always answers `204 No Content` and the "Sign out" button never gets stuck.

### `config/urls.py`

```python
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path

from accounts.views import logout_view, me
from common.views import health

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health", health),
    path("api/me", me),
    path("api/auth/logout", logout_view),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
```

> Do not add trailing slashes to `/api/health`, `/api/me` or
> `/api/auth/logout`. The frontend calls them exactly like that.

---

## 8. Run and test

```powershell
python manage.py runserver
```

Keep the terminal open and check:

1. <http://127.0.0.1:8000/api/health>
   ```json
   {"status": "ok"}
   ```
2. <http://127.0.0.1:8000/admin/> — log in with the superuser.
3. <http://127.0.0.1:8000/api/me> — while logged into `/admin/` in the same
   browser, this returns your user JSON.
4. Log out: open <http://127.0.0.1:8000/admin/> and click **Log out**, then
   reload `/api/me`. It should now return `403`.

If `/api/me` returns `403`, log into `/admin/` first and try again.

> The Sign out button in the frontend calls `POST /api/auth/logout` and then
> redirects to `login.html`. You can test the endpoint without the frontend:
> in `/admin/` open the browser devtools console and run
> `fetch("/api/auth/logout", {method: "POST", headers: {"X-CSRFToken": document.cookie.match(/csrftoken=([^;]+)/)[1]}})`.
> A `204` means it worked.

---

## 9. Save and push

Stop the server with `Ctrl+C`, then:

```powershell
cd C:\Users\12345\Desktop\DocuChain
git status
git add backend
git commit -m "Scaffold Django backend with MySQL, health and me endpoints"
git push -u origin backend/core-auth
```

Open a pull request from `backend/core-auth` into `main` on GitHub.

---

## Common MySQL errors

| Error | Fix |
| --- | --- |
| `Can't connect to MySQL server on '127.0.0.1'` | Start the MySQL80 service. Check `DB_HOST` and `DB_PORT`. |
| `Access denied for user 'docuchain_user'@'localhost'` | Wrong `DB_PASSWORD`, or the user was not created for the right host. Create it for both `localhost` and `127.0.0.1`. |
| `Unknown database 'docuchain'` | Run the `CREATE DATABASE` SQL again. |
| `mysqlclient` fails to install | Use the PyMySQL fallback described in step 3. |
| `django.db.utils.OperationalError: (1045)` | Same as access denied: fix the password in `.env`. |
| Migration error about `AUTH_USER_MODEL` | Drop and recreate the `docuchain` database, then migrate again. |

## After this milestone

Person A’s next tasks, one at a time:

1. `PATCH /api/me`
2. `POST /api/me/avatar` and `DELETE /api/me/avatar`
3. `POST /api/auth/password`
4. Login / register / logout / password-reset
5. Contact endpoint
6. Shared permissions: `IsAdmin`, `IsOwnerOrReviewer`
