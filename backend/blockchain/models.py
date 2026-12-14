"""Persistent local ledger for document anchors.

This is the Django port of Person C's standalone ``Blockchain`` package. The
hashing rule is deliberately the same:

    sha256(json({index, timestamp, document_hash, previous_hash}, sort_keys))

The difference is that blocks and anchors are stored in MySQL instead of an
in-memory list, so the chain survives a server restart and every module can
read it through the ORM.
"""

from django.conf import settings
from django.db import models
from django.utils import timezone

GENESIS_DOCUMENT_HASH = "GENESIS"
GENESIS_PREVIOUS_HASH = "0"


class Block(models.Model):
    """One block. Height 0 is the genesis block and has no anchors."""

    height = models.PositiveBigIntegerField(unique=True, db_index=True)
    block_hash = models.CharField(max_length=66, unique=True, db_index=True)
    previous_hash = models.CharField(max_length=66, blank=True, default="")
    document_hash = models.CharField(max_length=64, blank=True, default="")
    timestamp = models.DateTimeField(default=timezone.now, db_index=True)
    proposer = models.CharField(max_length=66, blank=True, default="")
    gas_used = models.BigIntegerField(default=0)
    size = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-height"]
        verbose_name = "block"
        verbose_name_plural = "blocks"

    def __str__(self):
        return f"Block #{self.height}"

    @property
    def is_genesis(self):
        return self.height == 0


class Anchor(models.Model):
    """A document fingerprint written into one block.

    The document fields are snapshots: the anchor survives even if the owner
    later purges the document from their library, which is the whole point of
    an audit chain.
    """

    class Status(models.TextChoices):
        ANCHORED = "anchored", "Anchored"
        PENDING = "pending", "Pending"
        REVOKED = "revoked", "Revoked"

    block = models.ForeignKey(
        Block,
        on_delete=models.CASCADE,
        related_name="anchors",
    )
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="anchors",
    )
    fingerprint = models.CharField(max_length=64, db_index=True)
    tx_hash = models.CharField(max_length=66, unique=True, db_index=True)
    name = models.CharField(max_length=255, blank=True, default="")
    owner_name = models.CharField(max_length=150, blank=True, default="")
    category = models.CharField(max_length=20, blank=True, default="")
    reference = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.ANCHORED,
        db_index=True,
    )
    anchored_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-anchored_at", "-pk"]
        indexes = [
            models.Index(fields=["status", "anchored_at"]),
            models.Index(fields=["fingerprint"]),
            models.Index(fields=["reference"]),
        ]
        verbose_name = "document anchor"
        verbose_name_plural = "document anchors"

    def __str__(self):
        return f"{self.name or self.reference or self.fingerprint[:12]} @ {self.block_id}"


# Keep the chain metadata in settings so a deployment can relabel it without a
# code change. These are display values only; nothing depends on a real node.
def network_name():
    return getattr(settings, "DOCUCHAIN_NETWORK", "DocuChain Local")


def chain_id():
    return getattr(settings, "DOCUCHAIN_CHAIN_ID", "docuchain-local")


def consensus_name():
    return getattr(settings, "DOCUCHAIN_CONSENSUS", "Proof of Authority")


def validator_address():
    """A stable demo validator address (40 hex characters)."""

    return getattr(
        settings,
        "DOCUCHAIN_VALIDATOR",
        "8f3c9b1a2d4e6f0b8a7c5d3e1f9a2b4c6d8e0f2a",
    )
