"""URL routes for the admin dashboard (Person C).

`config/urls.py` includes this file under the "/api/" prefix. Every route here
must use `common.permissions.IsAdmin`. Planned endpoints from
`Frontend/DASHBOARD-API.md`:

    path("admin/stats", views.AdminStatsView.as_view())
    path("admin/stats/growth", views.AdminGrowthView.as_view())
    path("admin/users", views.AdminUserListView.as_view())
    path("admin/users/<int:pk>", views.AdminUserDetailView.as_view())
    path("admin/reviews", views.ReviewQueueView.as_view())
    path("admin/reviews/<int:pk>/decision", views.ReviewDecisionView.as_view())
    path("admin/activity", views.AdminActivityView.as_view())

The `/api/admin/reports/*` routes live in `reports/urls.py`.
"""

urlpatterns = []
