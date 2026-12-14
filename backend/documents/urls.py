"""Routes for the documents app.

config/urls.py includes this file under the "/api/" prefix, so write paths
without "/api" and without trailing slashes. Literal routes must come before
the <int:pk> route so "stats" and "verify" are not read as ids.
"""

from django.urls import path

from documents import views

urlpatterns = [
    path("documents", views.DocumentListCreateView.as_view()),
    path("documents/stats", views.DocumentStatsView.as_view()),
    path("documents/verify", views.DocumentVerifyView.as_view()),
    path("documents/<int:pk>", views.DocumentDetailView.as_view()),
]
