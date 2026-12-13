"""Turns Django's HTML upload errors into JSON the frontend can show."""

from django.core.exceptions import RequestDataTooBig
from django.http import JsonResponse


class JsonUploadErrorMiddleware:
    """Keep error replies JSON even when the parser stops before the view.

    Without this, an oversized request body gets Django's HTML error page, so
    the page shows "Unexpected token '<'" instead of "file too large".

    `process_exception` is the hook that matters: Django converts
    SuspiciousOperation into a response at the view layer, so the exception
    never reaches __call__. A plain try/except around get_response() would
    never fire.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_exception(self, request, exception):
        if isinstance(exception, RequestDataTooBig):
            return JsonResponse(
                {"detail": "That file is too large for the server to accept."},
                status=400,
            )
        return None
