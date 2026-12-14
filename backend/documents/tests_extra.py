"""Tests for the features ported from Person B's core app.

Folders, sharing, trash and per-document verification are extras on top of the
fixed frontend contract; these tests keep them honest.
"""

import hashlib
import shutil
import tempfile
from pathlib import Path

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from documents.models import Document, DocumentShare, Folder
from notifications.models import Notification
from verifications.models import VerificationRecord

PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n"
OTHER_PDF = PDF + b"% new revision\n"
TAMPERED_PDF = PDF + b"% changed on disk\n"


class PortedFeatureTests(APITestCase):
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
            username="asha",
            password="pw",
            email="asha@example.com",
        )
        self.rahul = User.objects.create_user(
            username="rahul",
            password="pw",
            email="rahul@example.com",
        )
        self.client = APIClient()

    def upload(self, user=None, name="degree.pdf", content=PDF, **extra):
        self.client.force_login(user or self.asha)
        payload = {
            "file": SimpleUploadedFile(
                name,
                content,
                content_type="application/pdf",
            ),
            "category": "education",
        }
        payload.update(extra)
        return self.client.post("/api/documents", payload, format="multipart")

    def test_folders_are_owner_only(self):
        self.client.force_login(self.asha)
        created = self.client.post("/api/folders", {"name": "Tax"})
        self.assertEqual(created.status_code, 201)
        folder_id = created.data["id"]

        renamed = self.client.patch(
            f"/api/folders/{folder_id}",
            {"name": "Tax 2026"},
            format="json",
        )
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.data["name"], "Tax 2026")

        listing = self.client.get("/api/folders")
        self.assertEqual(len(listing.data), 1)

        self.client.force_login(self.rahul)
        hidden = self.client.get(f"/api/folders/{folder_id}")
        self.assertEqual(hidden.status_code, 404)

    def test_folder_with_documents_cannot_be_deleted(self):
        self.client.force_login(self.asha)
        folder = self.client.post("/api/folders", {"name": "Work"})
        uploaded = self.upload(
            folder=folder.data["id"],
        )
        self.assertEqual(uploaded.status_code, 201)
        self.assertEqual(
            Document.objects.get(pk=uploaded.data["id"]).folder_id,
            folder.data["id"],
        )

        response = self.client.delete(f"/api/folders/{folder.data['id']}")
        self.assertEqual(response.status_code, 400)

    def test_owner_can_share_and_recipient_can_read(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]

        shared = self.client.post(
            f"/api/documents/{document_id}/shares",
            {"email": self.rahul.email, "permission": "view"},
        )
        self.assertEqual(shared.status_code, 201)
        self.assertTrue(
            DocumentShare.objects.filter(
                document_id=document_id,
                shared_with=self.rahul,
            ).exists()
        )
        self.assertEqual(
            Notification.objects.filter(
                user=self.rahul,
                type=Notification.Type.SHARED,
            ).count(),
            1,
        )

        self.client.force_login(self.rahul)
        detail = self.client.get(f"/api/documents/{document_id}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["owner"], "asha")

        listing = self.client.get("/api/documents", {"scope": "shared"})
        self.assertEqual(listing.data["total"], 1)

    def test_view_share_cannot_edit_and_unshare_removes_access(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]
        self.client.post(
            f"/api/documents/{document_id}/shares",
            {"email": self.rahul.email, "permission": "view"},
        )

        self.client.force_login(self.rahul)
        blocked = self.client.patch(
            f"/api/documents/{document_id}",
            {"title": "Hijacked"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 403)

        self.client.force_login(self.asha)
        removed = self.client.post(
            f"/api/documents/{document_id}/unshare",
            {"email": self.rahul.email},
        )
        self.assertEqual(removed.status_code, 204)

        self.client.force_login(self.rahul)
        hidden = self.client.get(f"/api/documents/{document_id}")
        self.assertEqual(hidden.status_code, 403)

    def test_only_the_owner_manages_shares(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]
        self.client.post(
            f"/api/documents/{document_id}/shares",
            {"email": self.rahul.email, "permission": "edit"},
        )

        self.client.force_login(self.rahul)
        response = self.client.post(
            f"/api/documents/{document_id}/shares",
            {"email": "asha@example.com"},
        )
        self.assertEqual(response.status_code, 404)

    def test_trash_restore_and_purge(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]

        trashed = self.client.delete(f"/api/documents/{document_id}")
        self.assertEqual(trashed.status_code, 204)
        self.assertTrue(Document.objects.get(pk=document_id).is_trashed)

        active = self.client.get("/api/documents")
        self.assertEqual(active.data["total"], 0)
        stats = self.client.get("/api/documents/stats")
        self.assertEqual(stats.data["trash"], 1)

        restored = self.client.post(f"/api/documents/{document_id}/restore")
        self.assertEqual(restored.status_code, 200)
        self.assertFalse(Document.objects.get(pk=document_id).is_trashed)

        self.client.delete(f"/api/documents/{document_id}")
        purged = self.client.delete(f"/api/documents/{document_id}/purge")
        self.assertEqual(purged.status_code, 204)
        self.assertFalse(Document.objects.filter(pk=document_id).exists())

    def test_replacing_the_file_updates_hash_and_resets_status(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]
        Document.objects.filter(pk=document_id).update(
            status=Document.Status.VERIFIED
        )

        response = self.client.patch(
            f"/api/documents/{document_id}",
            {
                "file": SimpleUploadedFile(
                    "degree-v2.pdf",
                    OTHER_PDF,
                    content_type="application/pdf",
                ),
                "title": "Degree (revised)",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)

        document = Document.objects.get(pk=document_id)
        self.assertEqual(document.sha256, hashlib.sha256(OTHER_PDF).hexdigest())
        self.assertEqual(document.version, 2)
        self.assertEqual(document.status, Document.Status.PENDING)
        self.assertEqual(document.display_name, "Degree (revised)")

    def test_per_document_verify_checks_stored_bytes(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]

        checked = self.client.post(
            f"/api/documents/{document_id}/verify",
            {},
            format="multipart",
        )
        self.assertEqual(checked.status_code, 200)
        self.assertEqual(checked.data["status"], "verified")
        self.assertEqual(checked.data["source"], "stored_file")
        self.assertEqual(
            checked.data["expected_hash"],
            checked.data["actual_hash"],
        )

        document = Document.objects.get(pk=document_id)
        Path(document.file.path).write_bytes(TAMPERED_PDF)

        tampered = self.client.post(
            f"/api/documents/{document_id}/verify",
            {},
            format="multipart",
        )
        self.assertEqual(tampered.status_code, 200)
        self.assertEqual(tampered.data["status"], "rejected")
        self.assertNotEqual(
            tampered.data["expected_hash"],
            tampered.data["actual_hash"],
        )
        self.assertEqual(VerificationRecord.objects.count(), 2)

    def test_per_document_verify_accepts_an_uploaded_copy(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]
        Document.objects.filter(pk=document_id).update(
            status=Document.Status.VERIFIED
        )

        response = self.client.post(
            f"/api/documents/{document_id}/verify",
            {
                "file": SimpleUploadedFile(
                    "copy.pdf",
                    PDF,
                    content_type="application/pdf",
                )
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "verified")
        self.assertEqual(response.data["source"], "uploaded_file")

    def test_verification_history_for_one_document(self):
        uploaded = self.upload()
        document_id = uploaded.data["id"]
        self.client.post(
            f"/api/documents/{document_id}/verify",
            {},
            format="multipart",
        )

        response = self.client.get(
            f"/api/documents/{document_id}/verifications"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["status"], "verified")
