"""URL routing for the DocuChain API.

Frontend paths have no trailing slash: /api/me, /api/health, /api/auth/logout.
Keep it that way; Frontend/js/api.js calls them exactly as written.
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path

from accounts.views import avatar, change_password, logout_view, me
from common.views import health

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health", health, name="health"),
    path("api/me", me, name="me"),
    path("api/me/avatar", avatar, name="me-avatar"),
    path("api/auth/logout", logout_view, name="logout"),
    path("api/auth/password", change_password, name="change-password"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
