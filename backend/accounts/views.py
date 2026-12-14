"""Accounts and auth endpoints. Owner: Accounts & Auth."""

from io import BytesIO
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import authenticate, login
from django.contrib.auth import logout as django_logout
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.mail import send_mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.views.decorators.csrf import ensure_csrf_cookie
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from common.csrf import enforce_csrf
from common.ratelimit import (
    attempt_count,
    clear_attempts,
    client_ip,
    is_limited,
    record_attempt,
)
from audit.models import log_event

from .models import User
from .serializers import ProfileUpdateSerializer, RegisterSerializer, UserSerializer

# Pillow format name -> accepted input. Every avatar is stored as JPEG.
AVATAR_FORMATS = {"JPEG", "PNG", "WEBP"}
AVATAR_MAX_SIDE = 8192  # refuse absurd dimensions (decompression bombs)

PASSWORD_ATTEMPT_LIMIT = 5
PASSWORD_ATTEMPT_SECONDS = 15 * 60

LOGIN_ATTEMPT_LIMIT = 10
LOGIN_ATTEMPT_SECONDS = 15 * 60

REGISTER_ATTEMPT_LIMIT = 20
RESET_ATTEMPT_LIMIT = 10
HOUR = 60 * 60

REMEMBER_SECONDS = 14 * 24 * HOUR


def _user_json(user, request):
    return UserSerializer(user, context={"request": request}).data


def _truthy(value):
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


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
@authentication_classes([])
def login_view(request):
    """POST /api/auth/login — start a session with email (or username)."""
    enforce_csrf(request)

    email = (request.data.get("email") or request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    if not email or not password:
        return Response({"detail": "Send email and password."}, status=400)

    key = f"accounts:login:{client_ip(request)}"
    if is_limited(key, LOGIN_ATTEMPT_LIMIT):
        return Response(
            {"detail": "Too many sign-in attempts. Try again in 15 minutes."},
            status=429,
        )

    user = User.objects.filter(email__iexact=email).first()
    if user is None:
        user = User.objects.filter(username__iexact=email).first()

    signed_in = None
    if user is not None:
        signed_in = authenticate(request, username=user.username, password=password)

    if signed_in is None or not signed_in.is_active:
        # Same message for unknown email, wrong password and disabled account:
        # never reveal which accounts exist.
        record_attempt(key, LOGIN_ATTEMPT_SECONDS)
        log_event(
            actor=None,
            action="auth.failed",
            target=email,
            description="An incorrect email or password was rejected.",
            ip_address=client_ip(request),
        )
        return Response({"detail": "Email or password is incorrect."}, status=400)

    login(request, signed_in)
    # "Keep me signed in" = 14 days; otherwise the session ends when the
    # browser closes.
    request.session.set_expiry(
        REMEMBER_SECONDS if _truthy(request.data.get("remember")) else 0
    )
    clear_attempts(key)
    log_event(
        actor=signed_in,
        action="auth.login",
        target=signed_in.display_name,
        reference=str(signed_in.pk),
        description="A session was started.",
        ip_address=client_ip(request),
    )
    return Response(_user_json(signed_in, request))


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def register_view(request):
    """POST /api/auth/register — create a member and sign them in."""
    enforce_csrf(request)

    key = f"accounts:register:{client_ip(request)}"
    if is_limited(key, REGISTER_ATTEMPT_LIMIT):
        return Response(
            {"detail": "Too many accounts from this device. Try again later."},
            status=429,
        )

    serializer = RegisterSerializer(data=request.data)
    if not serializer.is_valid():
        record_attempt(key, HOUR)
        return Response(serializer.errors, status=400)

    user = serializer.save()
    login(request, user)
    log_event(
        actor=user,
        action="account.created",
        target=user.display_name,
        reference=str(user.pk),
        description="A new member account registered.",
        ip_address=client_ip(request),
    )
    return Response(_user_json(user, request), status=201)


@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    """End the session and clear the session cookie.

    Always answers 204, even without a session, so the Sign out button
    never gets stuck.
    """
    user = request.user if request.user.is_authenticated else None
    if user is not None:
        log_event(
            actor=user,
            action="auth.logout",
            target=user.display_name,
            reference=str(user.pk),
            description="The session was ended.",
            ip_address=client_ip(request),
        )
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
        probe = Image.open(upload)
        image_format = probe.format
        width, height = probe.size
        probe.verify()
    except (UnidentifiedImageError, OSError):
        return _avatar_error("That file is not a readable image.")

    if image_format not in AVATAR_FORMATS:
        return _avatar_error("Use a JPG, PNG or WebP image.")
    if max(width, height) > AVATAR_MAX_SIDE:
        return _avatar_error("That image is too large in pixels.")

    # Re-encode instead of storing the upload as-is: this applies the phone's
    # rotation, drops EXIF metadata (location, camera) and normalises the
    # format to JPEG. verify() leaves the stream unusable, hence the reopen.
    upload.seek(0)
    try:
        with Image.open(upload) as source:
            cleaned = ImageOps.exif_transpose(source).convert("RGB")
            buffer = BytesIO()
            cleaned.save(buffer, format="JPEG", quality=88, optimize=True)
    except (UnidentifiedImageError, OSError):
        return _avatar_error("That image could not be processed.")

    filename = f"user-{user.pk}-{uuid4().hex[:12]}.jpg"
    old_name = user.avatar.name if user.avatar else ""
    user.avatar.save(filename, ContentFile(buffer.getvalue()), save=False)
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
    failures = attempt_count(attempts_key)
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
        record_attempt(attempts_key, PASSWORD_ATTEMPT_SECONDS)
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
    clear_attempts(attempts_key)
    return Response(status=204)


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def password_reset(request):
    """POST /api/auth/password-reset — email a reset link.

    Always answers 204, even for an unknown address, so the page cannot be
    used to discover which emails have accounts.
    """
    enforce_csrf(request)

    key = f"accounts:reset:{client_ip(request)}"
    if is_limited(key, RESET_ATTEMPT_LIMIT):
        return Response(
            {"detail": "Too many requests. Try again in a little while."}, status=429
        )
    record_attempt(key, HOUR)

    email = (request.data.get("email") or "").strip()
    if email:
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user and user.has_usable_password():
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_url = (
                f"{settings.FRONTEND_URL.rstrip('/')}/pages/forgot-password.html"
                f"?uid={uid}&token={token}"
            )
            send_mail(
                subject="Reset your DocuChain password",
                message=(
                    "Someone asked to reset the password for this address.\n\n"
                    f"Open this link to choose a new one:\n{reset_url}\n\n"
                    "If it was not you, ignore this email. Nothing changes."
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=True,
            )

    return Response(status=204)


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def password_reset_confirm(request):
    """POST /api/auth/password-reset/confirm — finish the reset with a token."""
    enforce_csrf(request)

    uid = request.data.get("uid") or ""
    token = request.data.get("token") or ""
    new_password = request.data.get("new_password") or ""

    user = None
    try:
        pk = urlsafe_base64_decode(uid).decode()
        user = User.objects.filter(pk=pk, is_active=True).first()
    except (TypeError, ValueError, OverflowError, UnicodeDecodeError):
        user = None

    if user is None or not default_token_generator.check_token(user, token):
        return Response(
            {"detail": "That reset link is invalid or has already been used."},
            status=400,
        )

    try:
        validate_password(new_password, user)
    except ValidationError as error:
        return Response({"new_password": list(error.messages)}, status=400)

    user.set_password(new_password)
    user.save(update_fields=["password"])
    return Response(status=204)
