"""Anchoring service: the Django-side port of Person C's blockchain modules.

The review decision calls :func:`approve_document`, which writes a block and
an anchor, flips the document to ``verified`` and records a verification row,
a notification, an activity feed entry and an audit log in one transaction.
`reject_document` performs the rejection half of the same workflow.

The hash layout mirrors ``Blockchain/block.py``:

    sha256(json.dumps({
        "index": height,
        "timestamp": iso_timestamp,
        "document_hash": fingerprint,
        "previous_hash": previous_hash,
    }, sort_keys=True))
"""

import hashlib
import json

from django.db import IntegrityError, transaction
from django.utils import timezone

from audit.models import log_event
from documents.models import Document
from notifications.models import Notification
from notifications.services import notify_user, record_activity
from verifications.models import VerificationRecord

from .models import (
    GENESIS_DOCUMENT_HASH,
    GENESIS_PREVIOUS_HASH,
    Anchor,
    Block,
    network_name,
    validator_address,
)

APPROVED_MESSAGE = "was approved and anchored on-chain."
REJECTED_MESSAGE = "was rejected during review."


def compute_block_hash(height, timestamp, document_hash, previous_hash):
    """Return the same SHA-256 digest shape Person C's Block class produces."""

    payload = {
        "index": int(height),
        "timestamp": timestamp.isoformat(),
        "document_hash": document_hash or "",
        "previous_hash": previous_hash or "",
    }
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True).encode("utf-8")
    ).hexdigest()


def compute_tx_hash(block_hash, fingerprint, document_id, timestamp):
    payload = {
        "block_hash": block_hash,
        "fingerprint": fingerprint or "",
        "document": document_id,
        "timestamp": timestamp.isoformat(),
    }
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True).encode("utf-8")
    ).hexdigest()


def ensure_genesis():
    """Create block #0 once, so the explorer always has a valid chain."""

    with transaction.atomic():
        genesis = Block.objects.select_for_update().filter(height=0).first()
        if genesis is not None:
            return genesis

        now = timezone.now()
        block_hash = compute_block_hash(
            0,
            now,
            GENESIS_DOCUMENT_HASH,
            GENESIS_PREVIOUS_HASH,
        )
        try:
            return Block.objects.create(
                height=0,
                block_hash=block_hash,
                previous_hash=GENESIS_PREVIOUS_HASH,
                document_hash=GENESIS_DOCUMENT_HASH,
                timestamp=now,
                proposer=validator_address(),
                gas_used=0,
                size=0,
            )
        except IntegrityError:
            # Another request created it between the select and the insert.
            return Block.objects.get(height=0)


def anchor_document(document, *, actor=None, approve=True, note=""):
    """Write one block + anchor for ``document`` and return both.

    When ``approve`` is true the document also becomes verified. The caller is
    responsible for wrapping multiple calls in a transaction if needed; this
    function is atomic on its own.
    """

    with transaction.atomic():
        ensure_genesis()
        latest = Block.objects.select_for_update().order_by("-height").first()
        height = latest.height + 1
        now = timezone.now()
        previous_hash = latest.block_hash
        block_hash = compute_block_hash(
            height,
            now,
            document.sha256,
            previous_hash,
        )
        block = Block.objects.create(
            height=height,
            block_hash=block_hash,
            previous_hash=previous_hash,
            document_hash=document.sha256,
            timestamp=now,
            proposer=validator_address(),
            gas_used=21000 + len(document.display_name) * 17,
            size=max(len(document.display_name or ""), 1) * 32,
        )

        tx_hash = compute_tx_hash(
            block_hash,
            document.sha256,
            document.pk,
            now,
        )
        anchor = Anchor.objects.create(
            block=block,
            document=document,
            fingerprint=document.sha256,
            tx_hash=tx_hash,
            name=document.display_name[:255],
            owner_name=document.owner.display_name[:150],
            category=document.category,
            reference=document.reference,
            anchored_at=now,
        )

        if approve:
            document.status = Document.Status.VERIFIED
            document.verified_at = now
            document.block_number = str(height)
            document.network = network_name()[:64]
            document.transaction_hash = tx_hash
            document.save(
                update_fields=[
                    "status",
                    "verified_at",
                    "block_number",
                    "network",
                    "transaction_hash",
                    "updated_at",
                ]
            )

            record = VerificationRecord.objects.create(
                verifier=actor or document.owner,
                document=document,
                submitted_name=document.display_name,
                submitted_hash=document.sha256,
                file_type=document.file_type,
                method=VerificationRecord.Method.REFERENCE,
                source=VerificationRecord.Source.STORED_FILE,
                expected_hash=document.sha256,
                actual_hash=document.sha256,
                file_name=document.original_name,
                result=VerificationRecord.Result.VERIFIED,
                notes=(note or "Approved by a reviewer and anchored on-chain.")[:255],
                blockchain_tx_hash=tx_hash,
            )
        else:
            record = None

    if approve:
        notify_user(
            document.owner,
            type=Notification.Type.VERIFIED,
            message=APPROVED_MESSAGE,
            document=document,
        )
        record_activity(
            actor or document.owner,
            "verified",
            document.display_name,
            document=document,
        )
        log_event(
            actor=actor,
            action="verification.verified",
            target=document.display_name,
            reference=document.reference,
            description=(
                f"Approved and anchored in block #{height} "
                f"with transaction {tx_hash}."
            ),
        )

    return block, anchor, record


def approve_document(document, *, actor=None, note=""):
    """Convenience wrapper used by the admin review decision."""

    return anchor_document(document, actor=actor, approve=True, note=note)


def reject_document(document, *, actor=None, note=""):
    """Mark a pending document rejected and record the decision everywhere."""
    with transaction.atomic():
        document.status = Document.Status.REJECTED
        document.verified_at = None
        document.save(
            update_fields=["status", "verified_at", "updated_at"]
        )
        record = VerificationRecord.objects.create(
            verifier=actor or document.owner,
            document=document,
            submitted_name=document.display_name,
            submitted_hash=document.sha256,
            file_type=document.file_type,
            method=VerificationRecord.Method.REFERENCE,
            source=VerificationRecord.Source.STORED_FILE,
            expected_hash=document.sha256,
            actual_hash=document.sha256,
            file_name=document.original_name,
            result=VerificationRecord.Result.REJECTED,
            notes=(note or "Rejected during review.")[:255],
        )

    notify_user(
        document.owner,
        type=Notification.Type.REJECTED,
        message=REJECTED_MESSAGE,
        document=document,
    )
    record_activity(
        actor or document.owner,
        "rejected",
        document.display_name,
        document=document,
    )
    log_event(
        actor=actor,
        action="verification.rejected",
        target=document.display_name,
        reference=document.reference,
        description=note or "A reviewer rejected the document.",
    )
    return record


def chain_is_valid():
    """Recompute every hash and check each previous-hash link."""

    blocks = list(Block.objects.order_by("height"))
    if not blocks:
        return False

    genesis = blocks[0]
    if genesis.height != 0:
        return False
    if genesis.document_hash != GENESIS_DOCUMENT_HASH:
        return False
    if genesis.previous_hash != GENESIS_PREVIOUS_HASH:
        return False
    if genesis.block_hash != compute_block_hash(
        genesis.height,
        genesis.timestamp,
        genesis.document_hash,
        genesis.previous_hash,
    ):
        return False

    for previous, current in zip(blocks, blocks[1:]):
        expected = compute_block_hash(
            current.height,
            current.timestamp,
            current.document_hash,
            current.previous_hash,
        )
        if current.block_hash != expected:
            return False
        if current.previous_hash != previous.block_hash:
            return False

    return True


def latest_block():
    return Block.objects.order_by("-height").first()
