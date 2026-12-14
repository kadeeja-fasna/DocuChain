"""Tests for admin reports and the append-only audit log endpoints."""

import hashlib
from datetime import date, timedelta

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from audit.models import AuditLog, log_event
from blockchain.services import approve_document, reject_document
from documents.models import Document
from verifications.models import VerificationRecord

ROUTES = (
    "/api/admin/reports/summary",
    "/api/admin/reports/activity",
    "/api/admin/logs",
    "/api/admin/logs/stats",
)


def make_user(username, role=User.Role.MEMBER):
    return User.objects.create_user(
        username=username, password="pw", email=f"{username}@example.com", role=role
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


class ReportPermissionTests(APITestCase):
    def setUp(self):
        self.member = make_user("asha")
        self.client = APIClient()

    def test_anonymous_gets_401(self):
        for route in ROUTES:
            self.assertEqual(self.client.get(route).status_code, 401, route)

    def test_member_gets_403(self):
        self.client.force_login(self.member)
        for route in ROUTES:
            self.assertEqual(self.client.get(route).status_code, 403, route)


class ReportSummaryTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.approved = make_document(self.member, "Approved.pdf")
        self.declined = make_document(self.member, "Declined.pdf")
        make_document(self.member, "Waiting.pdf")
        approve_document(self.approved, actor=self.admin)
        reject_document(self.declined, actor=self.admin)

        self.client = APIClient()
        self.client.force_login(self.admin)

    def test_summary_counts_the_current_period(self):
        response = self.client.get("/api/admin/reports/summary", {"days": 30})

        self.assertEqual(response.status_code, 200)
        today = timezone.localdate()
        self.assertEqual(response.data["to"], today.isoformat())
        self.assertEqual(
            response.data["from"], (today - timedelta(days=29)).isoformat()
        )
        self.assertEqual(response.data["verifications"], 2)
        self.assertEqual(response.data["verified"], 1)
        self.assertEqual(response.data["rejected"], 1)
        self.assertEqual(response.data["pending"], 1)
        self.assertEqual(response.data["approval_rate"], 50)
        self.assertEqual(response.data["documents_uploaded"], 3)
        self.assertEqual(response.data["documents_anchored"], 1)
        self.assertGreaterEqual(response.data["active_users"], 1)
        self.assertIn("previous", response.data)
        self.assertIn("approval_rate", response.data["previous"])

    def test_previous_period_is_returned(self):
        old = make_document(self.member, "Old.pdf", Document.Status.REJECTED)
        record = VerificationRecord.objects.create(
            verifier=self.admin,
            document=old,
            submitted_name=old.display_name,
            submitted_hash=old.sha256,
            file_type="pdf",
            method=VerificationRecord.Method.REFERENCE,
            result=VerificationRecord.Result.REJECTED,
        )
        earlier = timezone.now() - timedelta(days=45)
        VerificationRecord.objects.filter(pk=record.pk).update(created_at=earlier)

        response = self.client.get("/api/admin/reports/summary", {"days": 30})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["previous"]["verifications"], 1)
        self.assertEqual(response.data["previous"]["rejected"], 1)
        self.assertEqual(response.data["previous"]["approval_rate"], 0)

    def test_days_are_clamped(self):
        response = self.client.get("/api/admin/reports/summary", {"days": 0})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["from"], response.data["to"])

        response = self.client.get("/api/admin/reports/summary", {"days": "junk"})
        self.assertEqual(response.status_code, 200)

    def test_activity_has_one_bucket_per_day(self):
        response = self.client.get(
            "/api/admin/reports/activity", {"days": 7, "interval": "day"}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["interval"], "day")
        self.assertEqual(len(response.data["items"]), 7)
        self.assertEqual(response.data["items"][-1]["date"], timezone.localdate().isoformat())
        today = response.data["items"][-1]
        self.assertEqual(today["verified"], 1)
        self.assertEqual(today["rejected"], 1)
        self.assertEqual(today["uploaded"], 3)
        self.assertEqual(today["anchored"], 1)

    def test_activity_weekly_buckets_start_on_monday(self):
        response = self.client.get(
            "/api/admin/reports/activity", {"days": 90, "interval": "week"}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["interval"], "week")
        for item in response.data["items"]:
            day = date.fromisoformat(item["date"])
            self.assertEqual(day.weekday(), 0)


class AuditLogTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.client = APIClient()
        self.client.force_login(self.admin)

    def add(self, action, target="Degree Certificate.pdf", category=None, status=None):
        return log_event(
            actor=self.admin,
            action=action,
            target=target,
            category=category,
            status=status,
        )

    def test_logs_are_newest_first_with_contract_fields(self):
        self.add("document.upload", "One.pdf")
        self.add("verification.verified", "Two.pdf")

        response = self.client.get("/api/admin/logs", {"page": 1, "page_size": 8})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 2)
        item = response.data["items"][0]
        self.assertEqual(item["target"], "Two.pdf")
        self.assertTrue(
            {"id", "timestamp", "actor", "actor_role", "action", "action_label",
             "category", "target", "reference", "status", "ip", "description"}
            <= set(item)
        )
        self.assertEqual(item["category"], AuditLog.Category.VERIFICATION)
        self.assertEqual(item["actor"], "admin")

    def test_logs_filter_by_category_status_and_search(self):
        self.add("verification.verified", "Degree.pdf")
        self.add("verification.rejected", "Property.pdf")
        self.add("document.upload", "Invoice.pdf")

        rejected = self.client.get("/api/admin/logs", {"status": "warning"})
        self.assertEqual(rejected.data["total"], 1)
        self.assertEqual(rejected.data["items"][0]["target"], "Property.pdf")

        verification = self.client.get("/api/admin/logs", {"category": "verification"})
        self.assertEqual(verification.data["total"], 2)

        search = self.client.get("/api/admin/logs", {"search": "invoice"})
        self.assertEqual(search.data["total"], 1)
        self.assertEqual(search.data["items"][0]["action"], "document.upload")

        search_ip = self.client.get("/api/admin/logs", {"search": "127.0.0.1"})
        self.assertEqual(search_ip.data["total"], 0)

    def test_logs_filter_by_inclusive_date_range(self):
        old = self.add("document.upload", "Old.pdf")
        earlier = timezone.now() - timedelta(days=10)
        AuditLog.objects.filter(pk=old.pk).update(created_at=earlier)
        self.add("document.upload", "Today.pdf")

        today = timezone.localdate().isoformat()
        response = self.client.get("/api/admin/logs", {"from": today, "to": today})
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["target"], "Today.pdf")

        response = self.client.get(
            "/api/admin/logs",
            {"from": (timezone.localdate() - timedelta(days=12)).isoformat(), "to": today},
        )
        self.assertEqual(response.data["total"], 2)

    def test_log_stats_respect_the_period_but_not_the_search(self):
        self.add("verification.verified", "One.pdf")
        self.add("verification.rejected", "Two.pdf")
        failure = log_event(actor=None, action="auth.failed", target="nobody@example.com")
        yesterday = timezone.now() - timedelta(days=1)
        AuditLog.objects.filter(pk=failure.pk).update(created_at=yesterday)

        response = self.client.get("/api/admin/logs/stats")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 3)
        self.assertEqual(response.data["success"], 1)
        self.assertEqual(response.data["warning"], 1)
        self.assertEqual(response.data["failed"], 1)

        today_only = self.client.get(
            "/api/admin/logs/stats", {"from": timezone.localdate().isoformat()}
        )
        self.assertEqual(today_only.data["total"], 2)
        self.assertEqual(today_only.data["failed"], 0)

    def test_logs_are_read_only(self):
        response = self.client.post("/api/admin/logs", {}, format="json")
        self.assertEqual(response.status_code, 405)
