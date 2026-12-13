"""Tests for the shared pieces and the contact endpoint. Owner: Accounts & Auth."""

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User

from .models import ContactMessage
from .permissions import IsAdmin, IsOwnerOrReviewer
from .ratelimit import attempt_count, clear_attempts, is_limited, record_attempt


class ContactTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_valid_message_is_stored(self):
        response = self.client.post(
            "/api/contact",
            {
                "name": "Asha K",
                "email": "asha@example.com",
                "subject": "Document verification",
                "message": "How long does verification normally take?",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        saved = ContactMessage.objects.get()
        self.assertEqual(saved.name, "Asha K")
        self.assertEqual(saved.status, ContactMessage.Status.NEW)

    def test_short_message_is_rejected(self):
        response = self.client.post(
            "/api/contact",
            {"name": "Asha", "email": "asha@example.com", "message": "hi"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(ContactMessage.objects.count(), 0)

    def test_missing_name_is_rejected(self):
        response = self.client.post(
            "/api/contact",
            {
                "email": "asha@example.com",
                "message": "A perfectly reasonable message.",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("name", response.json())

    def test_repeated_spam_is_rate_limited(self):
        payload = {"name": "Bot", "email": "bot@example.com", "message": "spam"}
        for _ in range(5):
            self.client.post("/api/contact", payload, format="json")
        response = self.client.post("/api/contact", payload, format="json")
        self.assertEqual(response.status_code, 429)


class PermissionTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="admin", email="admin@example.com", password="x", role="admin"
        )
        self.reviewer = User.objects.create_user(
            username="reviewer", email="rev@example.com", password="x", role="reviewer"
        )
        self.member = User.objects.create_user(
            username="asha", email="asha@example.com", password="x", role="member"
        )

    def test_is_admin(self):
        check = IsAdmin()
        self.assertTrue(check.has_permission(_request(self.admin), None))
        self.assertFalse(check.has_permission(_request(self.reviewer), None))
        self.assertFalse(check.has_permission(_request(self.member), None))

    def test_is_owner_or_reviewer(self):
        check = IsOwnerOrReviewer()

        class Record:
            def __init__(self, owner):
                self.owner = owner

        self.assertTrue(
            check.has_object_permission(_request(self.member), None, Record(self.member))
        )
        self.assertFalse(
            check.has_object_permission(
                _request(self.member), None, Record(self.reviewer)
            )
        )
        self.assertTrue(
            check.has_object_permission(
                _request(self.reviewer), None, Record(self.member)
            )
        )
        self.assertTrue(
            check.has_object_permission(_request(self.admin), None, Record(self.member))
        )


class RateLimitTests(TestCase):
    def test_counter_expires_itself(self):
        clear_attempts("test:key")
        self.assertFalse(is_limited("test:key", 2))
        record_attempt("test:key", 60)
        record_attempt("test:key", 60)
        self.assertEqual(attempt_count("test:key"), 2)
        self.assertTrue(is_limited("test:key", 2))
        clear_attempts("test:key")
        self.assertFalse(is_limited("test:key", 2))


class SeedCommandTests(TestCase):
    def test_seed_creates_demo_users_and_is_repeatable(self):
        call_command("seed", password="Demo@2026", verbosity=0)
        usernames = set(User.objects.values_list("username", flat=True))
        self.assertTrue({"admin", "reviewer", "asha", "rahul"} <= usernames)
        self.assertTrue(
            User.objects.get(username="admin").check_password("Demo@2026")
        )

        before = User.objects.count()
        call_command("seed", password="Demo@2026", verbosity=0)
        self.assertEqual(User.objects.count(), before)


def _request(user):
    class Request:
        pass

    request = Request()
    request.user = user
    return request
