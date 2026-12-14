"""URL routes for admin reports and the audit log (Person C)."""

from django.urls import path

from reports import views

urlpatterns = [
    path("admin/reports/summary", views.ReportSummaryView.as_view()),
    path("admin/reports/activity", views.ReportActivityView.as_view()),
    path("admin/logs", views.AuditLogListView.as_view()),
    path("admin/logs/stats", views.AuditLogStatsView.as_view()),
]
