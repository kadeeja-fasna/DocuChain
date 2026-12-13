"""URL routes for the audit log (Person C).

Most audit code is called from other views through `log_event()`, so this file
can stay empty until there are log endpoints to expose. If the
`/api/admin/logs` views live in this app, add them here, for example:

    path("admin/logs", views.AuditLogListView.as_view())
    path("admin/logs/stats", views.AuditLogStatsView.as_view())

`config/urls.py` includes this file under the "/api/" prefix.
"""

urlpatterns = []
