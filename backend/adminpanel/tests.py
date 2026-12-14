"""Tests for the admin console: stats, growth, directory and review queue.

The frontend hides these pages from members, but that is only a convenience.
Every test here checks the server-side rule as well.
"""

import hashlib

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from audit.models import AuditLog
from documents.models import Document


def make_user(username, role=User.Role.MEMBER, **extra):
    return User.objects.create_user(
        username=username,
        password="pw",
        email=f"{username}@example.com",
        role=role,
        **extra,
    )


def make_document(owner, title="Degree Certificate.pdf", status=Document.Status.PENDING):
    return Document.objects.create(
        owner=owner,
        title=title,
        category=Document.Category.EDUCATION,
        file=f"documents/{owner.pk}/{title}.pdf",
        original_name=title,
        file_type="pdf",
        size=100,
        sha256=hashlib.sha256(title.encode("utf-8")).hexdigest(),
        status=status,
    )


ADMIN_ROUTES = (
    "/api/admin/stats",
    "/api/admin/stats/growth",
    "/api/admin/users",
    "/api/admin/reviews",
    "/api/admin/activity",
)


class AdminPermissionTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.reviewer = make_user("reviewer", User.Role.REVIEWER)
        self.client = APIClient()

    def test_anonymous_gets_401(self):
        for route in ADMIN_ROUTES:
            response = self.client.get(route)
            self.assertEqual(response.status_code, 401, route)

    def test_member_gets_403(self):
        self.client.force_login(self.member)
        for route in ADMIN_ROUTES:
            response = self.client.get(route)
            self.assertEqual(response.status_code, 403, route)

    def test_reviewer_still_gets_403(self):
        self.client.force_login(self.reviewer)
        response = self.client.get("/api/admin/stats")
        self.assertEqual(response.status_code, 403)

    def test_admin_gets_200(self):
        self.client.force_login(self.admin)
        for route in ADMIN_ROUTES:
            response = self.client.get(route)
            self.assertEqual(response.status_code, 200, route)


class AdminStatsTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.first = make_user("asha")
        self.second = make_user("rahul")
        make_document(self.first, "One.pdf")
        make_document(self.first, "Two.pdf", Document.Status.VERIFIED)
        make_document(self.second, "Three.pdf", Document.Status.REJECTED)
        make_document(self.second, "Four.pdf")
        Document.objects.filter(title="Four.pdf").update(is_trashed=True)
        self.client = APIClient()
        self.client.force_login(self.admin)

    def test_stats_counts_active_documents_only(self):
        response = self.client.get("/api/admin/stats")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["users"], 3)
        self.assertEqual(response.data["documents"], 3)
        self.assertEqual(response.data["pending"], 1)
        self.assertEqual(response.data["verified_rate"], 33)
        self.assertIn("new_users", response.data)
        self.assertIn("verifications", response.data)

    def test_growth_returns_six_months_in_order(self):
        response = self.client.get("/api/admin/stats/growth")

        self.assertEqual(response.status_code, 200)
        items = response.data["items"]
        self.assertEqual(len(items), 6)
        self.assertEqual(
            [item["month"] for item in items],
            sorted(item["month"] for item in items),
        )
        self.assertEqual(items[-1]["month"], timezone.localdate().strftime("%Y-%m"))
        self.assertEqual(items[-1]["value"], 3)


class AdminUserDirectoryTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.asha = make_user("asha", first_name="Asha", last_name="K")
        self.rahul = make_user("rahul", first_name="Rahul", last_name="M")
        self.reviewer = make_user("fatima", User.Role.REVIEWER, first_name="Fatima")
        make_document(self.asha, "Asha.pdf")
        make_document(self.asha, "Asha two.pdf")
        make_document(self.rahul, "Rahul.pdf")
        Document.objects.filter(title="Asha two.pdf").update(is_trashed=True)
        self.client = APIClient()
        self.client.force_login(self.admin)

    def test_list_shape_and_newest_first(self):
        response = self.client.get(
            "/api/admin/users", {"ordering": "-joined_at", "page": 1, "page_size": 2}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 4)
        self.assertEqual(response.data["page"], 1)
        self.assertEqual(response.data["page_size"], 2)
        self.assertEqual(len(response.data["items"]), 2)
        item = response.data["items"][0]
        self.assertTrue(
            {"id", "name", "email", "role", "status", "documents",
             "joined_at", "last_active_at"} <= set(item)
        )
        self.assertRegex(item["joined_at"], r"^\d{4}-\d{2}-\d{2}$")

    def test_document_count_ignores_trash(self):
        response = self.client.get("/api/admin/users", {"search": "asha"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["documents"], 1)

    def test_role_and_status_filters(self):
        admins = self.client.get("/api/admin/users", {"role": "admin"})
        self.assertEqual([item["email"] for item in admins.data["items"]], ["admin@example.com"])

        reviewers = self.client.get("/api/admin/users", {"role": "reviewer"})
        self.assertEqual([item["email"] for item in reviewers.data["items"]], ["fatima@example.com"])

        active = self.client.get("/api/admin/users", {"status": "active"})
        self.assertEqual(active.data["total"], 4)

    def test_search_matches_name_and_email(self):
        response = self.client.get("/api/admin/users", {"search": "rahul"})
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["email"], "rahul@example.com")

    def test_patch_role_and_status_writes_an_audit_entry(self):
        response = self.client.patch(
            f"/api/admin/users/{self.rahul.pk}",
            {"role": "reviewer", "status": "suspended"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.rahul.refresh_from_db()
        self.assertEqual(self.rahul.role, User.Role.REVIEWER)
        self.assertEqual(self.rahul.status, User.Status.SUSPENDED)
        self.assertFalse(self.rahul.is_active)
        self.assertEqual(response.data["documents"], 1)

        log = AuditLog.objects.filter(actor=self.admin).latest("pk")
        self.assertEqual(log.action, "account.role_changed")
        self.assertIn("member -> reviewer", log.description)
        self.assertIn("active -> suspended", log.description)

    def test_patch_invalid_values(self):
        response = self.client.patch(
            f"/api/admin/users/{self.rahul.pk}", {"role": "wizard"}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("role", response.data)

        response = self.client.patch(
            f"/api/admin/users/{self.rahul.pk}", {"status": "deleted"}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("status", response.data)

    def test_patch_without_fields_is_a_bad_request(self):
        response = self.client.patch(
            f"/api/admin/users/{self.rahul.pk}", {}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_admin_cannot_suspend_themselves(self):
        response = self.client.patch(
            f"/api/admin/users/{self.admin.pk}",
            {"status": "suspended"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.is_active)

    def test_last_administrator_cannot_be_demoted(self):
        response = self.client.patch(
            f"/api/admin/users/{self.admin.pk}", {"role": "member"}, format="json"
        )
        self.assertEqual(response.status_code, 409)
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.role, User.Role.ADMIN)

    def test_unknown_user_is_404(self):
        response = self.client.patch(
            "/api/admin/users/999999", {"role": "member"}, format="json"
        )
        self.assertEqual(response.status_code, 404)


class AdminReviewQueueTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha", first_name="Asha", last_name="K")
        self.pending = make_document(self.member, "Property Deed.pdf")
        self.verified = make_document(
            self.member, "Degree.pdf", Document.Status.VERIFIED
        )
        self.client = APIClient()
        self.client.force_login(self.admin)

    def test_default_queue_only_lists_pending(self):
        response = self.client.get("/api/admin/reviews")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        item = response.data["items"][0]
        self.assertEqual(item["id"], self.pending.pk)
        self.assertEqual(item["name"], "Property Deed.pdf")
        self.assertEqual(item["owner"], "Asha K")
        self.assertIn("risk", item)
        self.assertIn("submitted_at", item)

    def test_status_filter(self):
        response = self.client.get("/api/admin/reviews", {"status": "verified"})
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["id"], self.verified.pk)

        all_items = self.client.get("/api/admin/reviews", {"status": "all"})
        self.assertEqual(all_items.data["total"], 2)

    def test_activity_timeline_reads_the_audit_log(self):
        AuditLog.objects.create(
            actor=self.admin,
            actor_name="Ada Admin",
            actor_role="admin",
            action="verification.verified",
            action_label="Document approved",
            category=AuditLog.Category.VERIFICATION,
            target="Property Deed.pdf",
            status=AuditLog.Status.SUCCESS,
        )
        response = self.client.get("/api/admin/activity")

        self.assertEqual(response.status_code, 200)
        item = response.data["items"][0]
        self.assertEqual(item["actor"], "Ada Admin")
        self.assertEqual(item["action"], "Document approved")
        self.assertEqual(item["target"], "Property Deed.pdf")
        self.assertEqual(item["type"], "review")
