"""Routes for the verifications app (included under /api/)."""

from django.urls import path

from verifications import views

urlpatterns = [
    path("verifications", views.VerificationListView.as_view()),
    path("verifications/stats", views.VerificationStatsView.as_view()),
]
