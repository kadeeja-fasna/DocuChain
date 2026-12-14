"""Tests for the read-only blockchain explorer.

The explorer reads the persistent ledger, so a document only appears after a
reviewer approved it. Pending and rejected documents never get an anchor.
"""

import hashlib

from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from blockchain.models import Anchor, Block, validator_address
from blockchain.services import anchor_document, ensure_genesis
from documents.models import Document

ROUTES = (
    "/api/explorer/stats",
    "/api/explorer/blocks",
    "/api/explorer/anchors",
)


def make_user(username, role=User.Role.MEMBER, **extra):
    return User.objects.create_user(
        username=username,
        password="pw",
        email=f"{username}@example.com",
        role=role,
        **extra,
    )


def make_document(owner, title="Degree Certificate.pdf", category=Document.Category.EDUCATION):
    return Document.objects.create(
        owner=owner,
        title=title,
        category=category,
        file=f"documents/{owner.pk}/{title}.pdf",
        original_name=title,
        file_type="pdf",
        size=100,
        sha256=hashlib.sha256(title.encode("utf-8")).hexdigest(),
    )


class ExplorerPermissionTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha")
        self.document = make_document(self.member)
        anchor_document(self.document, actor=self.admin)
        self.client = APIClient()

    def test_anonymous_gets_401(self):
        for route in ROUTES + ("/api/explorer/blocks/1", "/api/explorer/search?q=1"):
            self.assertEqual(self.client.get(route).status_code, 401, route)

    def test_member_gets_403(self):
        self.client.force_login(self.member)
        for route in ROUTES:
            self.assertEqual(self.client.get(route).status_code, 403, route)
        self.assertEqual(self.client.get("/api/explorer/blocks/1").status_code, 403)

    def test_admin_gets_200(self):
        self.client.force_login(self.admin)
        for route in ROUTES:
            self.assertEqual(self.client.get(route).status_code, 200, route)


class ExplorerReadTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin", User.Role.ADMIN)
        self.member = make_user("asha", first_name="Asha", last_name="K")
        self.first = make_document(self.member, "Degree Certificate.pdf")
        self.second = make_document(
            self.member, "Property Deed.pdf", Document.Category.PROPERTY
        )
        self.first_block, self.first_anchor, _ = anchor_document(
            self.first, actor=self.admin
        )
        self.second_block, self.second_anchor, _ = anchor_document(
            self.second, actor=self.admin
        )
        self.client = APIClient()
        self.client.force_login(self.admin)

    def test_stats_describe_the_chain(self):
        response = self.client.get("/api/explorer/stats")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["block_height"], 2)
        self.assertEqual(response.data["transactions"], 2)
        self.assertEqual(response.data["documents"], 2)
        self.assertEqual(response.data["validator"], "0x" + validator_address())
        self.assertEqual(response.data["status"], "operational")
        self.assertTrue(response.data["chain_id"])
        self.assertTrue(response.data["network"])
        self.assertTrue(response.data["consensus"])
        self.assertIsNotNone(response.data["latest_block_at"])

    def test_stats_creates_the_genesis_block_on_an_empty_chain(self):
        Block.objects.all().delete()
        response = self.client.get("/api/explorer/stats")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["block_height"], 0)
        self.assertEqual(Block.objects.count(), 1)

    def test_blocks_are_paginated_newest_first(self):
        response = self.client.get(
            "/api/explorer/blocks", {"page": 1, "page_size": 2}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 3)
        self.assertEqual(
            [item["height"] for item in response.data["items"]], [2, 1]
        )
        newest = response.data["items"][0]
        self.assertEqual(newest["transactions"], 1)
        self.assertEqual(newest["anchors"][0]["reference"], self.second.reference)
        self.assertEqual(newest["anchors"][0]["status"], Anchor.Status.ANCHORED)
        self.assertTrue(newest["hash"])
        self.assertEqual(newest["previous_hash"], self.first_block.block_hash)
        self.assertIn("size", newest)
        self.assertIn("gas_used", newest)

    def test_block_lookup_by_height_and_hash(self):
        by_height = self.client.get(f"/api/explorer/blocks/{self.second_block.height}")
        self.assertEqual(by_height.status_code, 200)
        self.assertEqual(by_height.data["height"], 2)
        self.assertEqual(len(by_height.data["anchors"]), 1)

        by_hash = self.client.get(f"/api/explorer/blocks/{self.second_block.block_hash}")
        self.assertEqual(by_hash.status_code, 200)
        self.assertEqual(by_hash.data["height"], 2)

        with_prefix = self.client.get(f"/api/explorer/blocks/0x{self.second_block.block_hash}")
        self.assertEqual(with_prefix.status_code, 200)
        self.assertEqual(with_prefix.data["height"], 2)

    def test_unknown_block_is_404(self):
        self.assertEqual(
            self.client.get("/api/explorer/blocks/999999").status_code, 404
        )
        self.assertEqual(
            self.client.get("/api/explorer/blocks/" + "f" * 64).status_code, 404
        )

    def test_anchors_can_be_searched(self):
        response = self.client.get("/api/explorer/anchors", {"search": "Property"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["items"][0]["name"], "Property Deed.pdf")
        self.assertEqual(response.data["items"][0]["owner"], "Asha K")

        by_owner = self.client.get("/api/explorer/anchors", {"search": "asha"})
        self.assertEqual(by_owner.data["total"], 2)

        by_reference = self.client.get(
            "/api/explorer/anchors", {"search": self.first.reference}
        )
        self.assertEqual(by_reference.data["total"], 1)

    def test_search_by_height_hash_transaction_and_fingerprint(self):
        cases = [
            (str(self.second_block.height), "block"),
            (self.second_block.block_hash, "block"),
            ("0x" + self.second_block.block_hash, "block"),
            (self.second_anchor.tx_hash, "transaction"),
            ("0x" + self.second_anchor.tx_hash, "transaction"),
            (self.first.sha256, "document"),
        ]
        for query, expected in cases:
            response = self.client.get("/api/explorer/search", {"q": query})
            self.assertEqual(response.status_code, 200, query)
            self.assertEqual(response.data["type"], expected, query)

    def test_search_by_validator_address(self):
        response = self.client.get(
            "/api/explorer/search", {"q": validator_address()}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["type"], "address")
        self.assertEqual(
            response.data["address"]["address"], "0x" + validator_address()
        )
        self.assertEqual(response.data["address"]["transactions"], 2)
        self.assertEqual(response.data["address"]["documents"], 2)

    def test_search_matches_reference_and_name(self):
        response = self.client.get(
            "/api/explorer/search", {"q": self.first.reference}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["type"], "document")
        self.assertEqual(response.data["document"]["name"], "Degree Certificate.pdf")

        response = self.client.get("/api/explorer/search", {"q": "Property"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["type"], "document")

    def test_search_miss_and_missing_query(self):
        self.assertEqual(
            self.client.get("/api/explorer/search", {"q": "nothing-here"}).status_code,
            404,
        )
        self.assertEqual(
            self.client.get("/api/explorer/search", {"q": ""}).status_code, 400
        )
        self.assertEqual(self.client.get("/api/explorer/search").status_code, 400)

    def test_pending_and_rejected_documents_are_not_exposed(self):
        pending = make_document(self.member, "Pending.pdf")
        rejected = make_document(self.member, "Rejected.pdf")
        rejected.status = Document.Status.REJECTED
        rejected.save(update_fields=["status"])

        for document in (pending, rejected):
            response = self.client.get(
                "/api/explorer/search", {"q": document.sha256}
            )
            self.assertEqual(response.status_code, 404)
            self.assertFalse(
                Anchor.objects.filter(fingerprint=document.sha256).exists()
            )

    def test_genesis_is_visible_and_has_no_anchors(self):
        ensure_genesis()
        response = self.client.get("/api/explorer/blocks/0")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["transactions"], 0)
        self.assertEqual(response.data["anchors"], [])
