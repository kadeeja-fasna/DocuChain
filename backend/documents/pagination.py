"""Page-number pagination in the shape the frontend expects.

``common.pagination.StandardPagination`` supplies the page/page_size handling
but keeps DRF's default ``{count, next, previous, results}`` envelope. Every
DocuChain list endpoint promises ``{items, total, page, page_size}`` instead.
"""

from rest_framework.response import Response

from common.pagination import StandardPagination


class ContractPagination(StandardPagination):
    def get_paginated_response(self, data):
        return Response(
            {
                "items": data,
                "total": self.page.paginator.count,
                "page": self.page.number,
                "page_size": self.get_page_size(self.request),
            }
        )
