"""Accounts and auth endpoints. Owner: Person A."""

from uuid import uuid4

from django.conf import settings
from django.contrib.auth import logout as django_logout
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.views.decorators.csrf import ensure_csrf_cookie
from PIL import Image, UnidentifiedImageError
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .serializers import ProfileUpdateSerializer, UserSerializer

# Pillow format name -> file extension. Anything else is refused.
AVATAR_FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}
AVATAR_MAX_SIDE = 8192  # refuse absurd dimensions (decompression bombs)

PASSWORD_ATTEMPT_LIMIT = 5
PASSWORD_ATTEMPT_SECONDS = 15 * 60


def _user_json(user, request):
    return UserSerializer(user, context={"request": request}).data


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
@ensure_csrf_cookie
def me(request):
    """GET returns the signed-in user, PATCH updates the profile.

    GET also sets the csrftoken cookie the frontend needs before it can send
    a PATCH/POST.
    """
    if request.method == "PATCH":
        serializer = ProfileUpdateSerializer(
            request.user, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(_user_json(user, request))

    return Response(_user_json(request.user, request))


@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    """End the session and clear the session cookie.

    Always answers 204, even without a session, so the Sign out button
    never gets stuck.
    """
    django_logout(request)
    return Response(status=204)


def _avatar_error(message):
    return Response({"avatar": [message]}, status=400)


def _delete_avatar(user):
    """Remove the file from disk and clear the field."""
    if not user.avatar:
        return
    storage = user.avatar.storage
    name = user.avatar.name
    user.avatar = None
    user.save(update_fields=["avatar"])
    if name:
        storage.delete(name)


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
def avatar(request):
    """POST replaces the photo, DELETE removes it. Both return the user JSON."""
    user = request.user

    if request.method == "DELETE":
        _delete_avatar(user)
        return Response(_user_json(user, request))

    upload = request.FILES.get("avatar")
    if upload is None:
        return _avatar_error("Send the image in a form field called 'avatar'.")

    limit = settings.AVATAR_MAX_MB * 1024 * 1024
    if upload.size == 0:
        return _avatar_error("That file is empty.")
    if upload.size > limit:
        return _avatar_error(
            f"Avatar must be smaller than {settings.AVATAR_MAX_MB} MB."
        )

    # The extension and the browser-supplied content type both lie. Decode the
    # file with Pillow instead: if it is not a real image, this raises.
    try:
        image = Image.open(upload)
        image_format = image.format
        width, height = image.size
        image.verify()
    except (UnidentifiedImageError, OSError):
        return _avatar_error("That file is not a readable image.")

    if image_format not in AVATAR_FORMATS:
        return _avatar_error("Use a JPG, PNG or WebP image.")
    if max(width, height) > AVATAR_MAX_SIDE:
        return _avatar_error("That image is too large in pixels.")

    upload.seek(0)  # verify() consumed the stream
    filename = f"user-{user.pk}-{uuid4().hex[:12]}.{AVATAR_FORMATS[image_format]}"

    old_name = user.avatar.name if user.avatar else ""
    user.avatar.save(filename, upload, save=False)
    user.save(update_fields=["avatar"])
    # Replace means replace: the previous file must not linger in MEDIA_ROOT.
    if old_name and old_name != user.avatar.name:
        user.avatar.storage.delete(old_name)

    return Response(_user_json(user, request))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    """Change the password, keeping the current session signed in."""
    user = request.user
    attempts_key = f"accounts:password-attempts:{user.pk}"
    failures = cache.get(attempts_key, 0)

    if failures >= PASSWORD_ATTEMPT_LIMIT:
        return Response(
            {"detail": "Too many wrong passwords. Try again in 15 minutes."},
            status=429,
        )

    current = request.data.get("current_password") or ""
    new = request.data.get("new_password") or ""
    if not current or not new:
        return Response(
            {"detail": "Send current_password and new_password."}, status=400
        )

    if not user.check_password(current):
        cache.set(attempts_key, failures + 1, PASSWORD_ATTEMPT_SECONDS)
        return Response(
            {"current_password": ["That is not your current password."]}, status=400
        )

    if current == new:
        return Response(
            {"new_password": ["The new password must be different."]}, status=400
        )

    try:
        validate_password(new, user)
    except ValidationError as error:
        return Response({"new_password": list(error.messages)}, status=400)

    user.set_password(new)
    user.save(update_fields=["password"])
    # Without this the session hash changes and the user is signed out.
    update_session_auth_hash(request, user)
    cache.delete(attempts_key)
    return Response(status=204)
