"""URL routes for the admin dashboard (Person C).

Included under ``/api/`` by config.urls, so paths have no ``/api`` prefix and
no trailing slash.
"""

from django.urls import path

from adminpanel import views

urlpatterns = [
    path("admin/stats", views.AdminStatsView.as_view()),
    path("admin/stats/growth", views.AdminGrowthView.as_view()),
    path("admin/users", views.AdminUserListView.as_view()),
    path("admin/users/<int:pk>", views.AdminUserDetailView.as_view()),
    path("admin/reviews", views.ReviewQueueView.as_view()),
    path(
        "admin/reviews/<int:pk>/decision",
        views.ReviewDecisionView.as_view(),
    ),
    path("admin/activity", views.AdminActivityView.as_view()),
]
