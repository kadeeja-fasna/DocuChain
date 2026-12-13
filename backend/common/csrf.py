"""CSRF enforcement for endpoints that allow anonymous callers.

DRF's SessionAuthentication checks CSRF only when a session user is already
signed in. Login, register, password-reset and contact are anonymous
endpoints, so they call enforce_csrf() themselves. Without it, another site
could submit these forms on a visitor's behalf (login CSRF).

The failure is a normal DRF PermissionDenied, so the client gets JSON
{"detail": "CSRF Failed: ..."} with status 403 instead of an HTML page.
"""

from rest_framework.authentication import CSRFCheck
from rest_framework.exceptions import PermissionDenied


def enforce_csrf(request):
    def _reject():
        raise PermissionDenied("CSRF check failed.")

    check = CSRFCheck(_reject)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise PermissionDenied(f"CSRF Failed: {reason}")
