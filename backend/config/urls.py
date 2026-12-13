"""URL routing for the DocuChain API.

Frontend paths have no trailing slash: /api/me, /api/health, /api/auth/logout.
Keep it that way; Frontend/js/api.js calls them exactly as written.
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve as static_serve

from accounts.views import (
    avatar,
    change_password,
    login_view,
    logout_view,
    me,
    password_reset,
    password_reset_confirm,
    register_view,
)
from common.views import contact, health

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health", health, name="health"),
    path("api/contact", contact, name="contact"),
    path("api/me", me, name="me"),
    path("api/me/avatar", avatar, name="me-avatar"),
    path("api/auth/login", login_view, name="login"),
    path("api/auth/register", register_view, name="register"),
    path("api/auth/logout", logout_view, name="logout"),
    path("api/auth/password", change_password, name="change-password"),
    path("api/auth/password-reset", password_reset, name="password-reset"),
    path(
        "api/auth/password-reset/confirm",
        password_reset_confirm,
        name="password-reset-confirm",
    ),
    # Person B's and Person C's apps provide their own urls.py, included here
    # under "/api/". Paths inside those files are relative to /api and have no
    # trailing slash, e.g. documents/urls.py defines "documents" and
    # "documents/stats". They can add endpoints without editing this file.
    path("api/", include("documents.urls")),
    path("api/", include("verifications.urls")),
    path("api/", include("notifications.urls")),
    path("api/", include("audit.urls")),
    path("api/", include("adminpanel.urls")),
    path("api/", include("reports.urls")),
    path("api/", include("explorer.urls")),
    path("api/", include("blockchain.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    # Development convenience: http://127.0.0.1:8000/ opens Frontend/index.html
    # and the whole static site is served from the same origin as /api, so the
    # session cookie works without CORS games. Production uses nginx instead.
    urlpatterns += [
        path(
            "",
            static_serve,
            {"document_root": settings.FRONTEND_DIR, "path": "index.html"},
        ),
        re_path(
            r"^(?P<path>.*)$",
            static_serve,
            {"document_root": settings.FRONTEND_DIR},
            name="frontend",
        ),
    ]
