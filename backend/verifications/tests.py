"""Tests for verification history paging, filtering and totals."""

from datetime import datetime, timezone as dt_timezone

from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from verifications.models import VerificationRecord


class VerificationHistoryTests(APITestCase):
    def setUp(self):
        self.asha = User.objects.create_user(username="asha", password="pw")
        self.rahul = User.objects.create_user(username="rahul", password="pw")
        self.client = APIClient()
        self.records = []
        for index, result in enumerate(
            (
                VerificationRecord.Result.VERIFIED,
                VerificationRecord.Result.PENDING,
                VerificationRecord.Result.NOT_FOUND,
            )
        ):
            self.records.append(
                VerificationRecord.objects.create(
                    verifier=self.asha,
                    submitted_name=f"file-{index}.pdf",
                    submitted_hash="a" * 64,
                    file_type="pdf",
                    method=VerificationRecord.Method.UPLOAD,
                    result=result,
                    notes="checked",
                )
            )
        # Give the records known timestamps: 1, 10 and 20 January 2026.
        for offset, record in zip((1, 10, 20), self.records):
            VerificationRecord.objects.filter(pk=record.pk).update(
                created_at=datetime(2026, 1, offset, 12, 0, tzinfo=dt_timezone.utc)
            )

    def test_anonymous_cannot_read_history(self):
        response = self.client.get("/api/verifications")
        self.assertEqual(response.status_code, 401)

    def test_history_uses_the_contract_envelope(self):
        self.client.force_login(self.asha)
        response = self.client.get("/api/verifications", {"page_size": 2})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"items", "total", "page", "page_size"})
        self.assertEqual(response.data["total"], 3)
        self.assertEqual(response.data["page_size"], 2)
        self.assertEqual(len(response.data["items"]), 2)

    def test_status_filter_and_stats(self):
        self.client.force_login(self.asha)
        filtered = self.client.get(
            "/api/verifications", {"status": "not_found"}
        )
        self.assertEqual(filtered.data["total"], 1)
        self.assertEqual(filtered.data["items"][0]["status"], "not_found")

        stats = self.client.get("/api/verifications/stats")
        self.assertEqual(stats.data["total"], 3)
        self.assertEqual(stats.data["verified"], 1)
        self.assertEqual(stats.data["pending"], 1)
        self.assertEqual(stats.data["not_found"], 1)
        self.assertEqual(stats.data["rejected"], 0)

    def test_date_range_filter(self):
        self.client.force_login(self.asha)
        response = self.client.get(
            "/api/verifications", {"from": "2026-01-05", "to": "2026-01-31"}
        )
        self.assertEqual(response.data["total"], 2)
        self.assertEqual(
            [item["name"] for item in response.data["items"]],
            ["file-2.pdf", "file-1.pdf"],
        )

    def test_other_users_records_are_hidden(self):
        VerificationRecord.objects.create(
            verifier=self.rahul,
            submitted_name="rahul.pdf",
            submitted_hash="b" * 64,
            file_type="pdf",
            method=VerificationRecord.Method.UPLOAD,
            result=VerificationRecord.Result.VERIFIED,
        )
        self.client.force_login(self.asha)
        response = self.client.get("/api/verifications")
        self.assertEqual(response.data["total"], 3)
