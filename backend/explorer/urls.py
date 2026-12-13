"""URL routes for the blockchain explorer (Person C).

`config/urls.py` includes this file under the "/api/" prefix. All routes are
admin-only. Planned routes:

    path("explorer/stats", views.ExplorerStatsView.as_view())
    path("explorer/blocks", views.BlockListView.as_view())
    path("explorer/blocks/<str:height_or_hash>", views.BlockDetailView.as_view())
    path("explorer/anchors", views.AnchorListView.as_view())
    path("explorer/search", views.ExplorerSearchView.as_view())
"""

urlpatterns = []
