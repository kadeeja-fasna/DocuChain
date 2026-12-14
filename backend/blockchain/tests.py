"""Tests for the persistent ledger and the review decision that writes to it.

Person C's standalone prototype kept the chain in a Python list. These tests
cover the Django port: blocks and anchors in MySQL, a valid hash chain across
restarts, and the side effects of approving or rejecting a document.
"""

import hashlib

from django.test import TestCase
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from audit.models import AuditLog
from blockchain.models import Anchor, Block
from blockchain.services import (
    anchor_document,
    approve_document,
    chain_is_valid,
    compute_block_hash,
    ensure_genesis,
    reject_document,
)
from documents.models import Document
from notifications.models import Activity, Notification
from verifications.models import VerificationRecord

PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n"


def make_user(username, role=User.Role.MEMBER):
    return User.objects.create_user(
        username=username, password="pw", email=f"{username}@example.com", role=role
    )


def make_document(owner, title="Degree Certificate.pdf"):
    return Document.objects.create(
        owner=owner,
        title=title,
        category=Document.Category.EDUCATION,
        file=f"documents/{owner.pk}/{title}.pdf",
        original_name=title,
        file_type="pdf",
        size=len(PDF),
        sha256=hashlib.sha256(title.encode("utf-8")).hexdigest(),
    )


class ChainServiceTests(TestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.document = make_document(self.member)

    def test_genesis_is_created_once_and_valid(self):
        first = ensure_genesis()
        second = ensure_genesis()

        self.assertEqual(first.pk, second.pk)
        self.assertEqual(first.height, 0)
        self.assertEqual(first.previous_hash, "0")
        self.assertEqual(first.document_hash, "GENESIS")
        self.assertEqual(Block.objects.count(), 1)
        self.assertTrue(chain_is_valid())

    def test_anchor_appends_a_linked_block(self):
        genesis = ensure_genesis()
        block, anchor, _record = anchor_document(self.document, actor=self.admin)

        self.assertEqual(block.height, 1)
        self.assertEqual(block.previous_hash, genesis.block_hash)
        self.assertEqual(block.document_hash, self.document.sha256)
        self.assertEqual(
            block.block_hash,
            compute_block_hash(
                block.height, block.timestamp, block.document_hash, block.previous_hash
            ),
        )
        self.assertEqual(anchor.block_id, block.pk)
        self.assertEqual(anchor.fingerprint, self.document.sha256)
        self.assertEqual(Anchor.objects.count(), 1)
        self.assertTrue(chain_is_valid())

    def test_approval_updates_document_and_records_everywhere(self):
        block, _anchor, record = approve_document(self.document, actor=self.admin)
        self.document.refresh_from_db()

        self.assertEqual(self.document.status, Document.Status.VERIFIED)
        self.assertEqual(self.document.block_number, str(block.height))
        self.assertTrue(self.document.transaction_hash)
        self.assertTrue(self.document.network)
        self.assertIsNotNone(self.document.verified_at)
        self.assertEqual(record.result, VerificationRecord.Result.VERIFIED)
        self.assertEqual(record.blockchain_tx_hash, self.document.transaction_hash)
        self.assertTrue(
            Notification.objects.filter(
                user=self.member, type=Notification.Type.VERIFIED
            ).exists()
        )
        self.assertTrue(
            Activity.objects.filter(user=self.admin, action="verified").exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(
                actor=self.admin, action="verification.verified"
            ).exists()
        )

    def test_rejection_does_not_create_a_block(self):
        ensure_genesis()
        record = reject_document(self.document, actor=self.admin, note="Unreadable")
        self.document.refresh_from_db()

        self.assertEqual(self.document.status, Document.Status.REJECTED)
        self.assertEqual(Block.objects.count(), 1)
        self.assertEqual(Anchor.objects.count(), 0)
        self.assertEqual(record.result, VerificationRecord.Result.REJECTED)
        self.assertTrue(
            Notification.objects.filter(
                user=self.member, type=Notification.Type.REJECTED
            ).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action="verification.rejected").exists()
        )

    def test_tampering_with_a_block_breaks_the_chain(self):
        anchor_document(self.document, actor=self.admin)
        self.assertTrue(chain_is_valid())

        block = Block.objects.get(height=1)
        block.document_hash = "0" * 64
        block.save(update_fields=["document_hash"])
        self.assertFalse(chain_is_valid())

    def test_anchor_survives_purging_the_document(self):
        anchor_document(self.document, actor=self.admin)
        label = self.document.display_name
        self.document.delete()

        anchor = Anchor.objects.get()
        self.assertIsNone(anchor.document)
        self.assertEqual(anchor.name, label)
        self.assertTrue(chain_is_valid())

    def test_block_numbers_increase_with_each_anchor(self):
        heights = []
        for index in range(3):
            document = make_document(self.member, title=f"Document {index}.pdf")
            block, _anchor, _record = anchor_document(document, actor=self.admin)
            heights.append(block.height)

        self.assertEqual(heights, [1, 2, 3])
        self.assertEqual([block.height for block in Block.objects.order_by("height")], [0, 1, 2, 3])
        self.assertTrue(chain_is_valid())


class ReviewDecisionApiTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.document = make_document(self.member)
        self.client = APIClient()

    def decide(self, decision, document=None):
        self.client.force_login(self.admin)
        return self.client.post(
            f"/api/admin/reviews/{(document or self.document).pk}/decision",
            {"decision": decision},
            format="json",
        )

    def test_approve_through_the_api(self):
        response = self.decide("approved")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], Document.Status.VERIFIED)
        self.assertEqual(Block.objects.count(), 2)
        self.assertEqual(Block.objects.get(height=1).anchors.count(), 1)

    def test_reject_through_the_api(self):
        response = self.decide("rejected")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], Document.Status.REJECTED)
        self.assertEqual(Block.objects.count(), 0)

    def test_deciding_twice_is_a_conflict(self):
        first = self.decide("approved")
        second = self.decide("approved")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 409)
        self.assertEqual(Block.objects.count(), 2)

    def test_invalid_decision_is_a_bad_request(self):
        response = self.decide("maybe")
        self.assertEqual(response.status_code, 400)

    def test_unknown_review_is_not_found(self):
        response = self.decide("approved")
        self.assertEqual(response.status_code, 200)

        self.client.force_login(self.admin)
        response = self.client.post(
            "/api/admin/reviews/999999/decision",
            {"decision": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, 404)

    def test_a_member_cannot_decide(self):
        self.client.force_login(self.member)
        response = self.client.post(
            f"/api/admin/reviews/{self.document.pk}/decision",
            {"decision": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(Block.objects.count(), 0)

    def test_approved_document_shows_anchor_metadata(self):
        self.decide("approved")
        self.client.force_login(self.member)

        response = self.client.get(f"/api/documents/{self.document.pk}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], Document.Status.VERIFIED)
        self.assertTrue(response.data["block_number"])
        self.assertTrue(response.data["transaction_hash"])
        self.assertIsNotNone(response.data["verified_at"])
