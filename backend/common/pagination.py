"""Pagination shared by every list endpoint. Owner: Accounts & Auth.

The frontend accepts either a plain array or this object shape; see
Frontend/DASHBOARD-API.md.
"""

from rest_framework.pagination import PageNumberPagination


class StandardPagination(PageNumberPagination):
    """`?page=2&page_size=25` with a sane ceiling."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100
