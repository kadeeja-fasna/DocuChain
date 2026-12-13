"""URL routes for document list, detail, stats and verify (Person B).

`config/urls.py` includes this file under the "/api/" prefix, so write paths
without "/api" and without trailing slashes (the frontend contract in
`Frontend/DASHBOARD-API.md` has none).

Add routes as the views are built, for example:

    from documents import views

    urlpatterns = [
        path("documents", views.DocumentListCreateView.as_view()),
        path("documents/stats", views.DocumentStatsView.as_view()),
        path("documents/verify", views.VerifyDocumentView.as_view()),
        path("documents/<int:pk>", views.DocumentDetailView.as_view()),
    ]

Keep "documents/stats" and "documents/verify" above "documents/<int:pk>" so
they are matched first.
"""

urlpatterns = []
