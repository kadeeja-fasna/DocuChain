"""Document verification workflow.

Ported from Person B's ``core/verification.py``. Verification compares the
SHA-256 fingerprint recorded at upload time with the current bytes of the
stored file, or with a copy the user uploads for comparison. Every attempt is
stored as a :class:`VerificationRecord` so the verification-history page has a
full audit trail.

Blockchain anchoring belongs to Person C. ``blockchain_tx_hash`` is already on
the record for that integration.
"""

from notifications.models import Notification
from notifications.services import notify_user, record_activity
from documents.services import file_hash, safe_name, stored_file_hash
from audit.models import log_event

from .models import VerificationRecord

MATCH_MESSAGE = "File hash matches the stored fingerprint."
TAMPERED_MESSAGE = (
    "The file does not match the stored fingerprint. It may have been altered."
)
MISSING_MESSAGE = "The stored file could not be read, so the check could not run."


def verify_document(document, *, user, uploaded_file=None, note=""):
    """Compare the stored file (or an uploaded copy) with ``document.sha256``.

    Returns the created :class:`VerificationRecord`. It never changes the
    document's review status; it only records what the hash comparison found.
    """

    expected = document.sha256 or stored_file_hash(document.file)
    if not document.sha256 and expected:
        document.sha256 = expected
        document.save(update_fields=["sha256", "updated_at"])

    if uploaded_file is not None:
        actual = file_hash(uploaded_file)
        source = VerificationRecord.Source.UPLOADED_FILE
        file_name = safe_name(uploaded_file)
        method = VerificationRecord.Method.UPLOAD
    else:
        actual = stored_file_hash(document.file)
        source = VerificationRecord.Source.STORED_FILE
        file_name = (document.original_name or "")[:255]
        method = VerificationRecord.Method.REFERENCE

    if not expected or not actual:
        result = VerificationRecord.Result.NOT_FOUND
        message = MISSING_MESSAGE
    elif actual == expected:
        result = VerificationRecord.Result.VERIFIED
        message = MATCH_MESSAGE
    else:
        result = VerificationRecord.Result.REJECTED
        message = TAMPERED_MESSAGE

    record = VerificationRecord.objects.create(
        verifier=user,
        document=document,
        submitted_name=document.display_name,
        submitted_hash=actual,
        file_type=document.file_type,
        method=method,
        source=source,
        expected_hash=expected,
        actual_hash=actual,
        file_name=file_name,
        result=result,
        notes=(note or message)[:255],
    )

    passed = result == VerificationRecord.Result.VERIFIED
    record_activity(
        user,
        "verified" if passed else "rejected",
        document.display_name,
        document=document,
    )
    notify_user(
        user,
        type=(
            Notification.Type.VERIFIED
            if passed
            else Notification.Type.REJECTED
        ),
        message=(
            "was verified — the hash matches the stored fingerprint."
            if passed
            else "failed verification — the hash does not match."
        ),
        document=document,
    )

    # Let the owner know when somebody else runs a failing check.
    if not passed and user is not None and document.owner_id != user.id:
        notify_user(
            document.owner,
            type=Notification.Type.REJECTED,
            message=(
                "failed verification when "
                f"{getattr(user, 'display_name', 'a shared user')} checked it."
            ),
            document=document,
        )

    log_event(
        actor=user,
        action=(
            "verification.verified"
            if passed
            else (
                "verification.not_found"
                if result == VerificationRecord.Result.NOT_FOUND
                else "verification.rejected"
            )
        ),
        target=document.display_name,
        reference=document.reference,
        description=record.notes,
    )
    return record
