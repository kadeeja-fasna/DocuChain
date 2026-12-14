"""URL routes for the blockchain explorer (Person C)."""

from django.urls import path

from explorer import views

urlpatterns = [
    path("explorer/stats", views.ExplorerStatsView.as_view()),
    path("explorer/blocks", views.BlockListView.as_view()),
    path(
        "explorer/blocks/<str:height_or_hash>",
        views.BlockDetailView.as_view(),
    ),
    path("explorer/anchors", views.AnchorListView.as_view()),
    path("explorer/search", views.ExplorerSearchView.as_view()),
]
