"""Shared API helpers. Owner: Accounts & Auth (common/)."""

from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .csrf import enforce_csrf
from .ratelimit import client_ip, is_limited, record_attempt
from .serializers import ContactMessageSerializer

CONTACT_ATTEMPT_LIMIT = 5
CONTACT_ATTEMPT_SECONDS = 10 * 60


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def health(request):
    """Liveness probe. Also the cheapest way to obtain a csrftoken cookie."""
    return Response({"status": "ok"})


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def contact(request):
    """Store a message from pages/contact.html and show it in the admin."""
    enforce_csrf(request)

    key = f"common:contact:{client_ip(request)}"
    if is_limited(key, CONTACT_ATTEMPT_LIMIT):
        return Response(
            {"detail": "You have sent several messages already. Try again later."},
            status=429,
        )

    serializer = ContactMessageSerializer(data=request.data)
    if not serializer.is_valid():
        record_attempt(key, CONTACT_ATTEMPT_SECONDS)
        return Response(serializer.errors, status=400)

    message = serializer.save(ip_address=client_ip(request))
    return Response(
        {
            "id": message.pk,
            "detail": "Thanks — your message reached us. We reply within 1–2 days.",
        },
        status=201,
    )
