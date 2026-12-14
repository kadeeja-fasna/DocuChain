"""Upload validation, hashing and storage.

The browser may send a fingerprint, but it is never trusted. Everything in
this module works on the bytes the server actually received.

The SHA-256 helpers (``file_hash`` / ``stored_file_hash``) are the same idea
as Person B's ``core/hashing.py``, adapted to the group app layout.
"""

import hashlib
from pathlib import Path

from django.conf import settings
from django.db import IntegrityError

from audit.models import log_event
from notifications.services import record_activity

from .models import Document

ALLOWED_EXTENSIONS = {
    ".pdf": "pdf",
    ".png": "png",
    ".jpg": "jpg",
    ".jpeg": "jpg",
}

MAX_FILENAME_LENGTH = 255
CHUNK_SIZE = 1024 * 1024

STATUS_MESSAGES = {
    Document.Status.VERIFIED: "File hash matches the anchored record.",
    Document.Status.PENDING: "This document is waiting for review.",
    Document.Status.REJECTED: "This document was rejected during review.",
}


class InvalidUpload(Exception):
    """The uploaded bytes are missing, too large or of the wrong type."""


class DuplicateDocument(Exception):
    """The same owner already uploaded exactly these bytes."""

    def __init__(self, document_id=None):
        self.document_id = document_id
        super().__init__("You have already uploaded this file.")


def status_message(status):
    return STATUS_MESSAGES.get(status, "")


def max_upload_bytes():
    return int(getattr(settings, "MAX_UPLOAD_MB", 10)) * 1024 * 1024


def safe_name(upload):
    """Return just the original file name, never a client-supplied path."""

    name = Path(getattr(upload, "name", "") or "document").name
    return name[-MAX_FILENAME_LENGTH:]


def sniff_type(head):
    """Identify a file from its first bytes, not from its extension."""

    if head.startswith(b"%PDF-"):
        return "pdf"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    return None


def validate_upload(upload):
    """Validate an UploadedFile and return its canonical type.

    Raises InvalidUpload with a human-readable message. The file pointer is
    always reset to the beginning before returning.
    """

    if upload is None:
        raise InvalidUpload("Choose a file to upload.")

    original_name = safe_name(upload)
    extension = Path(original_name).suffix.lower()
    file_type = ALLOWED_EXTENSIONS.get(extension)
    if file_type is None:
        raise InvalidUpload("Only PDF, PNG or JPG files are allowed.")

    size = getattr(upload, "size", None)
    if not size:
        raise InvalidUpload("The file is empty.")
    if size > max_upload_bytes():
        raise InvalidUpload(
            f"File is larger than {getattr(settings, 'MAX_UPLOAD_MB', 10)} MB."
        )

    head = upload.read(8)
    upload.seek(0)
    sniffed = sniff_type(head)
    if sniffed is None:
        raise InvalidUpload(
            "The file content does not look like a PDF, PNG or JPG."
        )
    if sniffed != file_type:
        raise InvalidUpload("The file extension does not match its content.")

    return file_type


def file_hash(upload):
    """Return the lowercase SHA-256 hex digest of an UploadedFile."""

    digest = hashlib.sha256()
    upload.seek(0)
    for chunk in upload.chunks():
        digest.update(chunk)
    upload.seek(0)
    return digest.hexdigest()


def stored_file_hash(field_file):
    """Hash a Django FieldFile from storage, or return "" if unavailable."""

    if not field_file or not field_file.name:
        return ""

    try:
        handle = field_file.storage.open(field_file.name, "rb")
    except (FileNotFoundError, OSError):
        return ""

    try:
        digest = hashlib.sha256()
        for chunk in iter(lambda: handle.read(CHUNK_SIZE), b""):
            digest.update(chunk)
        return digest.hexdigest()
    finally:
        handle.close()


def create_document(user, data):
    """Validate, fingerprint, store and record one uploaded document.

    Raises InvalidUpload or DuplicateDocument. The caller turns those into a
    400 response with a useful message.
    """

    upload = data["file"]
    file_type = validate_upload(upload)
    digest = file_hash(upload)

    duplicate = Document.objects.filter(owner=user, sha256=digest).first()
    if duplicate is not None:
        raise DuplicateDocument(duplicate.pk)

    original_name = safe_name(upload)
    title = (data.get("title") or "").strip() or original_name
    folder = data.get("folder")
    if folder is not None and folder.owner_id != user.id:
        folder = None

    document = Document(
        owner=user,
        folder=folder,
        title=title[:255],
        category=data["category"],
        reference=(data.get("reference") or "").strip()[:64],
        description=(data.get("description") or "").strip(),
        original_name=original_name,
        file_type=file_type,
        size=upload.size,
        sha256=digest,
        status=Document.Status.PENDING,
    )

    try:
        document.file.save(original_name, upload, save=False)
        document.save()
    except IntegrityError:
        # Two requests uploaded the same bytes at the same time; the unique
        # constraint caught the second one. Remove the orphaned file.
        document.file.delete(save=False)
        duplicate = Document.objects.filter(owner=user, sha256=digest).first()
        raise DuplicateDocument(duplicate.pk if duplicate else None)

    record_activity(user, "uploaded", document.display_name, document=document)
    log_event(
        actor=user,
        action="document.upload",
        target=document.display_name,
        reference=document.reference,
        description=(
            f"Stored {document.file_type.upper()} file "
            f"({document.size} bytes) and recorded its SHA-256 fingerprint."
        ),
    )
    return document
