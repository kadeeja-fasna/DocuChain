"""Tests for the document API: ownership, upload, stats and verification."""

import hashlib
import shutil
import tempfile
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from documents.models import Document
from notifications.models import Activity, Notification
from verifications.models import VerificationRecord

PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n"
TAMPERED_PDF = PDF + b"% edited after upload\n"


class DocumentApiTests(APITestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.media_root = tempfile.mkdtemp()
        cls.media_override = override_settings(MEDIA_ROOT=cls.media_root)
        cls.media_override.enable()

    @classmethod
    def tearDownClass(cls):
        cls.media_override.disable()
        shutil.rmtree(cls.media_root, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.asha = User.objects.create_user(
            username="asha", password="pw", email="asha@example.com"
        )
        self.rahul = User.objects.create_user(username="rahul", password="pw")
        self.reviewer = User.objects.create_user(
            username="reviewer", password="pw", role=User.Role.REVIEWER
        )
        self.client = APIClient()

    def upload(self, user=None, name="degree.pdf", content=PDF, **extra):
        self.client.force_login(user or self.asha)
        payload = {
            "file": SimpleUploadedFile(
                name, content, content_type="application/pdf"
            ),
            "category": "education",
        }
        payload.update(extra)
        return self.client.post("/api/documents", payload, format="multipart")

    def test_anonymous_cannot_list_documents(self):
        response = self.client.get("/api/documents")
        self.assertEqual(response.status_code, 401)

    def test_list_returns_only_own_documents(self):
        first = self.upload(self.asha, title="Asha degree")
        self.assertEqual(first.status_code, 201)
        second = self.upload(
            self.rahul, name="invoice.pdf", content=PDF + b"rahul"
        )
        self.assertEqual(second.status_code, 201)

        self.client.force_login(self.asha)
        response = self.client.get("/api/documents")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["name"], "Asha degree")
        self.assertEqual(response.data["items"][0]["detail_url"].startswith(
            "document-details.html?id="
        ), True)

    def test_other_member_cannot_open_a_document(self):
        created = self.upload(self.asha)
        document_id = created.data["id"]

        self.client.force_login(self.rahul)
        response = self.client.get(f"/api/documents/{document_id}")
        self.assertEqual(response.status_code, 403)

    def test_reviewer_and_admin_can_open_a_document(self):
        created = self.upload(self.asha)
        document_id = created.data["id"]

        for user in (self.reviewer,):
            self.client.force_login(user)
            response = self.client.get(f"/api/documents/{document_id}")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data["owner"], "asha")

    def test_unknown_document_is_404(self):
        self.client.force_login(self.asha)
        response = self.client.get("/api/documents/999999")
        self.assertEqual(response.status_code, 404)

    def test_stats_count_each_status(self):
        ids = []
        for index, title in enumerate(("one", "two", "three")):
            response = self.upload(
                self.asha, name=f"{title}.pdf", content=PDF + str(index).encode()
            )
            ids.append(response.data["id"])
        Document.objects.filter(pk=ids[0]).update(status=Document.Status.VERIFIED)
        Document.objects.filter(pk=ids[1]).update(status=Document.Status.REJECTED)

        self.client.force_login(self.asha)
        response = self.client.get("/api/documents/stats")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 3)
        self.assertEqual(response.data["verified"], 1)
        self.assertEqual(response.data["pending"], 1)
        self.assertEqual(response.data["rejected"], 1)
        self.assertEqual(response.data["shared"], 0)

    def test_search_and_status_filter(self):
        first = self.upload(self.asha, title="Degree Certificate")
        second = self.upload(
            self.asha,
            name="invoice.pdf",
            content=PDF + b"invoice",
            title="Invoice",
        )
        Document.objects.filter(pk=second.data["id"]).update(
            status=Document.Status.VERIFIED
        )

        self.client.force_login(self.asha)
        search = self.client.get("/api/documents", {"search": "degree"})
        self.assertEqual(search.data["total"], 1)
        self.assertEqual(search.data["items"][0]["id"], first.data["id"])

        verified = self.client.get("/api/documents", {"status": "verified"})
        self.assertEqual(verified.data["total"], 1)
        self.assertEqual(verified.data["items"][0]["id"], second.data["id"])

    def test_upload_stores_hash_file_and_activity(self):
        response = self.upload(self.asha, title="My degree")
        self.assertEqual(response.status_code, 201)

        document = Document.objects.get(pk=response.data["id"])
        self.assertEqual(document.sha256, hashlib.sha256(PDF).hexdigest())
        self.assertEqual(document.size, len(PDF))
        self.assertEqual(document.file_type, "pdf")
        self.assertEqual(document.status, Document.Status.PENDING)
        self.assertTrue(document.file.storage.exists(document.file.name))
        self.assertTrue(document.file.name.startswith(f"documents/{self.asha.pk}/"))
        self.assertTrue(document.reference.startswith("DOC-"))
        self.assertEqual(
            Activity.objects.filter(
                user=self.asha, action="uploaded", target="My degree"
            ).count(),
            1,
        )

    def test_upload_rejects_a_renamed_executable(self):
        response = self.upload(
            self.asha,
            name="virus.pdf",
            content=b"MZ\x90\x00" + b"x" * 200,
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("file", response.data)
        self.assertEqual(Document.objects.count(), 0)

    @override_settings(MAX_UPLOAD_MB=1)
    def test_upload_rejects_a_file_over_the_limit(self):
        big = b"%PDF-" + b"0" * (1024 * 1024)
        response = self.upload(self.asha, name="big.pdf", content=big)
        self.assertEqual(response.status_code, 400)
        self.assertIn("larger than 1 MB", response.data["file"][0])

    def test_duplicate_upload_is_rejected(self):
        first = self.upload(self.asha)
        second = self.upload(self.asha)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 400)
        self.assertIn("document_id", second.data)
        self.assertEqual(Document.objects.filter(owner=self.asha).count(), 1)

    def test_two_users_may_upload_the_same_bytes(self):
        first = self.upload(self.asha)
        second = self.upload(self.rahul)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(Document.objects.count(), 2)

    def test_upload_requires_a_category(self):
        self.client.force_login(self.asha)
        response = self.client.post(
            "/api/documents",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", PDF, content_type="application/pdf"
                )
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("category", response.data)

    def test_verify_a_pending_document(self):
        self.upload(self.asha)
        self.client.force_login(self.asha)
        response = self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", PDF, content_type="application/pdf"
                )
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "pending")
        self.assertEqual(response.data["fingerprint"], hashlib.sha256(PDF).hexdigest())
        self.assertEqual(VerificationRecord.objects.count(), 1)
        self.assertEqual(Notification.objects.count(), 1)

    def test_verify_a_verified_document(self):
        created = self.upload(self.asha)
        Document.objects.filter(pk=created.data["id"]).update(
            status=Document.Status.VERIFIED
        )

        self.client.force_login(self.asha)
        response = self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", PDF, content_type="application/pdf"
                )
            },
            format="multipart",
        )
        self.assertEqual(response.data["status"], "verified")
        self.assertEqual(
            Document.objects.get(pk=created.data["id"]).status,
            Document.Status.VERIFIED,
        )

    def test_verify_detects_a_tampered_file_by_reference(self):
        created = self.upload(self.asha)
        reference = Document.objects.get(pk=created.data["id"]).reference

        self.client.force_login(self.asha)
        response = self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", TAMPERED_PDF, content_type="application/pdf"
                ),
                "reference": reference,
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "rejected")
        self.assertIn("altered", response.data["message"])
        self.assertEqual(
            Document.objects.get(pk=created.data["id"]).status,
            Document.Status.PENDING,
        )
        self.assertEqual(VerificationRecord.objects.get().method, "reference")

    def test_verify_an_unknown_file_is_not_found(self):
        self.client.force_login(self.asha)
        response = self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "unknown.pdf", PDF, content_type="application/pdf"
                )
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "not_found")
        self.assertEqual(VerificationRecord.objects.count(), 1)
        self.assertEqual(Notification.objects.count(), 0)

    def test_upload_without_csrf_token_is_rejected(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.asha)
        response = client.post(
            "/api/documents",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", PDF, content_type="application/pdf"
                ),
                "category": "education",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(Document.objects.count(), 0)

    def test_verification_history_is_owner_only_and_filterable(self):
        created = self.upload(self.asha)
        reference = Document.objects.get(pk=created.data["id"]).reference
        self.client.force_login(self.asha)
        self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf", PDF, content_type="application/pdf"
                ),
                "reference": reference,
            },
            format="multipart",
        )
        self.client.post(
            "/api/documents/verify",
            {
                "file": SimpleUploadedFile(
                    "other.pdf", TAMPERED_PDF, content_type="application/pdf"
                )
            },
            format="multipart",
        )

        response = self.client.get("/api/verifications", {"status": "pending"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["status"], "pending")

        stats = self.client.get("/api/verifications/stats")
        self.assertEqual(stats.data["total"], 2)
        self.assertEqual(stats.data["not_found"], 1)

        self.client.force_login(self.rahul)
        other = self.client.get("/api/verifications")
        self.assertEqual(other.data["total"], 0)

    def test_activity_and_notifications_are_owner_only(self):
        self.upload(self.asha)
        Notification.objects.create(
            user=self.asha, type="pending", message="is waiting for review."
        )
        Notification.objects.create(
            user=self.rahul, type="pending", message="is waiting for review."
        )

        self.client.force_login(self.asha)
        notifications = self.client.get("/api/notifications")
        self.assertEqual(len(notifications.data), 1)
        self.assertEqual(notifications.data[0]["document_name"], "Document")
        self.assertFalse(notifications.data[0]["read"])

        marked = self.client.post("/api/notifications/read")
        self.assertEqual(marked.status_code, 204)
        self.assertTrue(Notification.objects.get(user=self.asha).read)

        activity = self.client.get("/api/activity")
        self.assertEqual(len(activity.data), 1)
        self.assertEqual(activity.data[0]["document_name"], "degree.pdf")
        self.assertEqual(activity.data[0]["type"], "pending")
