"""Routes for the notifications app (included under /api/)."""

from django.urls import path

from notifications import views

urlpatterns = [
    path("notifications", views.NotificationListView.as_view()),
    path("notifications/read", views.NotificationReadView.as_view()),
    path(
        "notifications/unread-count",
        views.NotificationUnreadCountView.as_view(),
    ),
    path(
        "notifications/<int:pk>/read",
        views.NotificationReadOneView.as_view(),
    ),
    path("activity", views.ActivityListView.as_view()),
]
