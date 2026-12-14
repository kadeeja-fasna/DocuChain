"""Routes for the notifications app (included under /api/)."""

from django.urls import path

from notifications import views

urlpatterns = [
    path("notifications", views.NotificationListView.as_view()),
    path("notifications/read", views.NotificationReadView.as_view()),
    path("activity", views.ActivityListView.as_view()),
]
