"""Tests for verification history visibility after a shared check."""

import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from documents.models import Document, DocumentShare

PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n"


class SharedVerificationHistoryTests(APITestCase):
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
        self.owner = User.objects.create_user(username="asha", password="pw")
        self.reviewer = User.objects.create_user(
            username="reviewer",
            password="pw",
            email="reviewer@example.com",
        )
        self.client = APIClient()

        self.client.force_login(self.owner)
        uploaded = self.client.post(
            "/api/documents",
            {
                "file": SimpleUploadedFile(
                    "degree.pdf",
                    PDF,
                    content_type="application/pdf",
                ),
                "category": "education",
            },
            format="multipart",
        )
        self.document = Document.objects.get(pk=uploaded.data["id"])
        DocumentShare.objects.create(
            document=self.document,
            shared_with=self.reviewer,
            shared_by=self.owner,
            permission=DocumentShare.Permission.VIEW,
        )

    def test_owner_sees_a_check_run_by_a_shared_user(self):
        self.client.force_login(self.reviewer)
        checked = self.client.post(
            f"/api/documents/{self.document.pk}/verify",
            {},
            format="multipart",
        )
        self.assertEqual(checked.status_code, 200)
        self.assertEqual(checked.data["status"], "verified")

        self.client.force_login(self.owner)
        history = self.client.get("/api/verifications")
        self.assertEqual(history.status_code, 200)
        self.assertEqual(history.data["total"], 1)
        item = history.data["items"][0]
        self.assertEqual(item["name"], self.document.display_name)
        self.assertEqual(item["status"], "verified")
        self.assertEqual(item["source"], "stored_file")

        stats = self.client.get("/api/verifications/stats")
        self.assertEqual(stats.data["total"], 1)
        self.assertEqual(stats.data["verified"], 1)
