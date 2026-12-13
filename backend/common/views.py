"""Shared API helpers. Owner: Person A (common/)."""

from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def health(request):
    """Liveness probe. Also the cheapest way to obtain a csrftoken cookie."""
    return Response({"status": "ok"})
