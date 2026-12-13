"""Tests for the accounts and auth endpoints.

Run them with:

    python manage.py test accounts -v 2
"""

import io
import shutil
import tempfile

from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from PIL import Image
from rest_framework.test import APIClient

from .models import User


def image_bytes(fmt="JPEG", size=(64, 64), noise=False):
    """A real image, so Pillow's validation is exercised properly."""
    buffer = io.BytesIO()
    if noise:
        image = Image.effect_noise(size, 100).convert("RGB")
    else:
        image = Image.new("RGB", size, "white")
    image.save(buffer, format=fmt)
    return buffer.getvalue()


def upload(data, name="photo.jpg", content_type="image/jpeg"):
    return SimpleUploadedFile(name, data, content_type=content_type)


class ApiTestCase(TestCase):
    """Shared setup: a signed-in member and a throwaway media directory."""

    def setUp(self):
        cache.clear()  # rate-limit counters must not leak between tests
        self.media_root = tempfile.mkdtemp(prefix="docuchain-test-media-")
        override = override_settings(MEDIA_ROOT=self.media_root)
        override.enable()
        self.addCleanup(override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, True)

        self.user = User.objects.create_user(
            username="asha",
            email="asha@example.com",
            password="OldPass@2026",
            first_name="Asha",
            last_name="K",
        )
        self.other = User.objects.create_user(
            username="rahul", email="rahul@example.com", password="OldPass@2026"
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)


class MeTests(ApiTestCase):
    def test_signed_out_gets_401(self):
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/me").status_code, 401)

    def test_get_shape_matches_contract(self):
        response = self.client.get("/api/me")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["name"], "Asha K")
        self.assertEqual(body["email"], "asha@example.com")
        self.assertEqual(body["workspace"], "Personal workspace")
        self.assertEqual(body["role"], "member")
        self.assertEqual(
            body["notifications"],
            {"verification": True, "activity": True, "product": False},
        )
        self.assertIn("joined_at", body)
        self.assertEqual(body["avatar_url"], "")

    def test_patch_updates_profile_fields(self):
        response = self.client.patch(
            "/api/me",
            {
                "name": "Asha Krishnan",
                "email": "asha.k@example.com",
                "workspace": "Legal team",
                "phone": "+91 98765 43210",
                "location": "Calicut, Kerala",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["name"], "Asha Krishnan")
        self.assertEqual(body["workspace"], "Legal team")
        self.assertEqual(body["phone"], "+91 98765 43210")
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Asha")
        self.assertEqual(self.user.last_name, "Krishnan")

    def test_patch_notifications(self):
        response = self.client.patch(
            "/api/me",
            {"notifications": {"activity": False, "product": True}},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["notifications"],
            {"verification": True, "activity": False, "product": True},
        )

    def test_patch_ignores_unknown_fields_and_role(self):
        response = self.client.patch(
            "/api/me",
            {"name": "Asha K", "role": "admin", "is_staff": True, "nonsense": 1},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "member")
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, "member")
        self.assertFalse(self.user.is_staff)

    def test_patch_rejects_email_of_another_user(self):
        response = self.client.patch(
            "/api/me", {"email": "rahul@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_patch_allows_keeping_own_email(self):
        response = self.client.patch(
            "/api/me", {"email": "asha@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 200)

    def test_patch_rejects_blank_name(self):
        response = self.client.patch("/api/me", {"name": "   "}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("name", response.json())

    @override_settings(DATA_UPLOAD_MAX_MEMORY_SIZE=1024 * 1024)
    def test_oversized_body_returns_json_not_html(self):
        response = self.client.patch(
            "/api/me", data="x" * (2 * 1024 * 1024), content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response["Content-Type"].startswith("application/json"))
        self.assertIn("detail", response.json())

    def test_patch_replaces_blank_workspace_with_default(self):
        response = self.client.patch("/api/me", {"workspace": ""}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["workspace"], "Personal workspace")


class AvatarTests(ApiTestCase):
    def test_upload_sets_avatar_url(self):
        response = self.client.post(
            "/api/me/avatar", {"avatar": upload(image_bytes())}, format="multipart"
        )
        self.assertEqual(response.status_code, 200)
        url = response.json()["avatar_url"]
        self.assertTrue(url.endswith(".jpg"))
        self.user.refresh_from_db()
        self.assertTrue(self.user.avatar)

    def test_upload_accepts_png_and_webp(self):
        for fmt in ("PNG", "WEBP"):
            with self.subTest(fmt=fmt):
                response = self.client.post(
                    "/api/me/avatar",
                    {"avatar": upload(image_bytes(fmt), name=f"a.{fmt.lower()}")},
                    format="multipart",
                )
                self.assertEqual(response.status_code, 200)

    def test_upload_replaces_previous_file(self):
        self.client.post(
            "/api/me/avatar", {"avatar": upload(image_bytes())}, format="multipart"
        )
        self.user.refresh_from_db()
        first = self.user.avatar.name

        self.client.post(
            "/api/me/avatar",
            {"avatar": upload(image_bytes("PNG"), name="b.png")},
            format="multipart",
        )
        self.user.refresh_from_db()
        self.assertNotEqual(self.user.avatar.name, first)
        self.assertFalse(self.user.avatar.storage.exists(first))

    def test_upload_rejects_non_image(self):
        response = self.client.post(
            "/api/me/avatar",
            {"avatar": upload(b"not an image", name="evil.jpg")},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("avatar", response.json())

    def test_upload_rejects_missing_file(self):
        response = self.client.post("/api/me/avatar", {}, format="multipart")
        self.assertEqual(response.status_code, 400)

    @override_settings(AVATAR_MAX_MB=1)
    def test_upload_rejects_file_over_limit_with_readable_error(self):
        big = image_bytes(size=(1400, 1400), noise=True)
        self.assertGreater(len(big), 1024 * 1024)
        response = self.client.post(
            "/api/me/avatar", {"avatar": upload(big)}, format="multipart"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("smaller than 1 MB", response.json()["avatar"][0])

    def test_delete_removes_file_and_field(self):
        self.client.post(
            "/api/me/avatar", {"avatar": upload(image_bytes())}, format="multipart"
        )
        self.user.refresh_from_db()
        name = self.user.avatar.name
        storage = self.user.avatar.storage

        response = self.client.delete("/api/me/avatar")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["avatar_url"], "")
        self.user.refresh_from_db()
        self.assertFalse(self.user.avatar)
        self.assertFalse(storage.exists(name))

    def test_delete_without_avatar_is_harmless(self):
        response = self.client.delete("/api/me/avatar")
        self.assertEqual(response.status_code, 200)


class PasswordTests(ApiTestCase):
    def test_wrong_current_password_returns_400_not_500(self):
        response = self.client.post(
            "/api/auth/password",
            {"current_password": "wrong", "new_password": "NewPass@2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("current_password", response.json())

    def test_weak_new_password_returns_400(self):
        response = self.client.post(
            "/api/auth/password",
            {"current_password": "OldPass@2026", "new_password": "123"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("new_password", response.json())

    def test_missing_fields_return_400(self):
        response = self.client.post(
            "/api/auth/password", {"current_password": "OldPass@2026"}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_change_keeps_session_and_sets_new_password(self):
        response = self.client.post(
            "/api/auth/password",
            {"current_password": "OldPass@2026", "new_password": "NewPass@2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.client.get("/api/me").status_code, 200)

        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewPass@2026"))
        self.assertFalse(self.user.check_password("OldPass@2026"))


class RealSessionTests(TestCase):
    """No force_authenticate: real login, real CSRF enforcement."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
    def test_patch_without_csrf_token_is_refused(self):
        client = Client(enforce_csrf_checks=True)
        client.login(username="asha", password="OldPass@2026")
        response = client.patch(
            "/api/me", {"phone": "123"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 403)

    def test_patch_with_csrf_token_succeeds(self):
        client = Client(enforce_csrf_checks=True)
        client.login(username="asha", password="OldPass@2026")
        # This is exactly what Frontend/js/api.js does: read the cookie from
        # /api/me, then send it back as X-CSRFToken.
        token = client.get("/api/me").cookies["csrftoken"].value
        response = client.patch(
            "/api/me",
            {"phone": "123"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)

    def test_logout_ends_session(self):
        self.client.login(username="asha", password="OldPass@2026")
        self.assertEqual(self.client.get("/api/me").status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout").status_code, 204)
        self.assertEqual(self.client.get("/api/me").status_code, 401)


class LoginTests(TestCase):
    """POST /api/auth/login and the rate limit around it."""

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
        self.client = APIClient()

    def test_login_with_email_starts_session(self):
        response = self.client.post(
            "/api/auth/login",
            {"email": "asha@example.com", "password": "OldPass@2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email"], "asha@example.com")
        self.assertEqual(self.client.get("/api/me").status_code, 200)

    def test_login_accepts_username_too(self):
        response = self.client.post(
            "/api/auth/login",
            {"email": "asha", "password": "OldPass@2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)

    def test_wrong_password_returns_400(self):
        response = self.client.post(
            "/api/auth/login",
            {"email": "asha@example.com", "password": "nope"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["detail"], "Email or password is incorrect."
        )
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_unknown_email_gives_the_same_answer(self):
        response = self.client.post(
            "/api/auth/login",
            {"email": "nobody@example.com", "password": "nope"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["detail"], "Email or password is incorrect."
        )

    def test_missing_fields_returns_400(self):
        response = self.client.post("/api/auth/login", {}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_login_is_csrf_protected(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login",
            data={"email": "asha@example.com", "password": "OldPass@2026"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("CSRF", response.json()["detail"])

    def test_repeated_failures_are_rate_limited(self):
        for _ in range(10):
            self.client.post(
                "/api/auth/login",
                {"email": "asha@example.com", "password": "nope"},
                format="json",
            )
        response = self.client.post(
            "/api/auth/login",
            {"email": "asha@example.com", "password": "OldPass@2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 429)


class RegisterTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_register_creates_member_and_signs_in(self):
        response = self.client.post(
            "/api/auth/register",
            {
                "name": "Asha Krishnan",
                "email": "Asha@Example.com",
                "password": "NewPass@2026",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertEqual(body["name"], "Asha Krishnan")
        self.assertEqual(body["role"], "member")
        self.assertEqual(self.client.get("/api/me").status_code, 200)

        user = User.objects.get(email="Asha@Example.com")
        self.assertEqual(user.username, "asha")
        self.assertNotEqual(user.password, "NewPass@2026")
        self.assertTrue(user.check_password("NewPass@2026"))

    def test_duplicate_email_is_rejected(self):
        User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
        response = self.client.post(
            "/api/auth/register",
            {
                "name": "Other Asha",
                "email": "ASHA@example.com",
                "password": "NewPass@2026",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_weak_password_is_rejected(self):
        response = self.client.post(
            "/api/auth/register",
            {"name": "Asha", "email": "asha@example.com", "password": "1234"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())

    def test_username_collision_gets_a_suffix(self):
        User.objects.create_user(
            username="asha", email="first@example.com", password="OldPass@2026"
        )
        response = self.client.post(
            "/api/auth/register",
            {
                "name": "Second Asha",
                "email": "asha@another.com",
                "password": "NewPass@2026",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            User.objects.get(email="asha@another.com").username, "asha2"
        )


class PasswordResetTests(TestCase):
    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
    )
    def test_known_email_receives_a_link(self):
        user = User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
        response = APIClient().post(
            "/api/auth/password-reset", {"email": "asha@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(len(mail.outbox), 1)
        body = mail.outbox[0].body
        self.assertIn("forgot-password.html?uid=", body)
        self.assertIsNotNone(user)

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
    )
    def test_unknown_email_answers_the_same_and_sends_nothing(self):
        mail.outbox = []
        response = APIClient().post(
            "/api/auth/password-reset", {"email": "nobody@example.com"}, format="json"
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(mail.outbox, [])

    def test_confirm_with_valid_token_changes_password(self):
        user = User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)

        response = APIClient().post(
            "/api/auth/password-reset/confirm",
            {"uid": uid, "token": token, "new_password": "Brand@New2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 204)
        user.refresh_from_db()
        self.assertTrue(user.check_password("Brand@New2026"))

    def test_confirm_with_bad_token_returns_400(self):
        user = User.objects.create_user(
            username="asha", email="asha@example.com", password="OldPass@2026"
        )
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        response = APIClient().post(
            "/api/auth/password-reset/confirm",
            {"uid": uid, "token": "bad-token", "new_password": "Brand@New2026"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

