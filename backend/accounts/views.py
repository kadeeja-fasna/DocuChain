"""Accounts and auth endpoints. Owner: Person A."""

from django.contrib.auth import logout as django_logout
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .serializers import UserSerializer


@api_view(["GET"])
@permission_classes([IsAuthenticated])
@ensure_csrf_cookie
def me(request):
    """Return the signed-in user. Also sets the csrftoken cookie the
    frontend needs before it can send a POST."""
    serializer = UserSerializer(request.user, context={"request": request})
    return Response(serializer.data)


@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    """End the session and clear the session cookie.

    Always answers 204, even without a session, so the Sign out button
    never gets stuck.
    """
    django_logout(request)
    return Response(status=204)
