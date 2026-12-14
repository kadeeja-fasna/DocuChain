"""Routes for the documents app.

config/urls.py includes this file under the "/api/" prefix, so write paths
without "/api" and without trailing slashes. Literal routes must come before
the <int:pk> route so "stats" and "verify" are not read as ids.
"""

from django.urls import path

from documents import views

urlpatterns = [
    # Folders (Person B: library sidebar).
    path("folders", views.FolderListCreateView.as_view()),
    path("folders/<int:pk>", views.FolderDetailView.as_view()),
    # Fixed frontend-contract endpoints.
    path("documents", views.DocumentListCreateView.as_view()),
    path("documents/stats", views.DocumentStatsView.as_view()),
    path("documents/verify", views.DocumentVerifyView.as_view()),
    # One document.
    path("documents/<int:pk>", views.DocumentDetailView.as_view()),
    path("documents/<int:pk>/verify", views.DocumentVerifyByIdView.as_view()),
    path("documents/<int:pk>/download", views.DocumentDownloadView.as_view()),
    path("documents/<int:pk>/shares", views.DocumentSharesView.as_view()),
    path("documents/<int:pk>/unshare", views.DocumentUnshareView.as_view()),
    path("documents/<int:pk>/restore", views.DocumentRestoreView.as_view()),
    path("documents/<int:pk>/purge", views.DocumentPurgeView.as_view()),
    path(
        "documents/<int:pk>/verifications",
        views.DocumentVerificationHistoryView.as_view(),
    ),
]
