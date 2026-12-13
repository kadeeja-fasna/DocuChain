"""One JSON error shape for the whole API. Owner: Accounts & Auth.

Frontend/DASHBOARD-API.md promises:

    401  no session            (the page redirects to loginUrl)
    403  signed in, wrong role (the page shows "no access")
    404  record does not exist

DRF gets 403/404 right out of the box, but it answers an anonymous caller
with 403 as well, because SessionAuthentication sends no WWW-Authenticate
header. The frontend cannot tell "sign in again" from "you are not allowed",
so NotAuthenticated is turned into 401 here.
"""

from rest_framework.exceptions import NotAuthenticated
from rest_framework.views import exception_handler


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is not None and isinstance(exc, NotAuthenticated):
        response.status_code = 401
        response.data.setdefault(
            "detail", "Authentication credentials were not provided."
        )
    return response
