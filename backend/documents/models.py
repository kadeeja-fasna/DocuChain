"""Document storage, folders, ownership and sharing.

Owner: Person B. Every uploaded file belongs to exactly one user, stores the
SHA-256 fingerprint of its bytes, and starts in the "pending" state until a
reviewer approves or rejects it.

The Folder, DocumentShare and trash helpers come from Person B's original
``core`` app and were moved into this app so the group backend keeps one
consistent set of models.
"""

import mimetypes
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils import timezone


def document_upload_path(instance, filename):
    """Store files privately as documents/<user id>/<random>.<extension>.

    The client never chooses the stored path: only the extension is kept, and
    even that is checked against the allowed list by documents.services.
    """

    suffix = Path(filename).suffix.lower()
    if suffix not in {".pdf", ".png", ".jpg", ".jpeg"}:
        suffix = ".bin"
    return f"documents/{instance.owner_id}/{uuid4().hex}{suffix}"


class Folder(models.Model):
    """A private folder tree used by the document library sidebar."""

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="folders",
    )
    name = models.CharField(max_length=255)
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="children",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        indexes = [
            models.Index(fields=["owner", "parent"]),
        ]

    def __str__(self):
        return self.name


class Document(models.Model):
    """One uploaded document and its verification fingerprint."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        VERIFIED = "verified", "Verified"
        REJECTED = "rejected", "Rejected"

    class Category(models.TextChoices):
        IDENTITY = "identity", "Identity"
        EDUCATION = "education", "Education"
        PROPERTY = "property", "Property"
        MEDICAL = "medical", "Medical"
        FINANCIAL = "financial", "Financial"
        LEGAL = "legal", "Legal"
        EMPLOYMENT = "employment", "Employment"
        OTHER = "other", "Other"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="documents",
    )
    folder = models.ForeignKey(
        Folder,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="documents",
    )
    title = models.CharField(max_length=255)
    category = models.CharField(max_length=20, choices=Category.choices)
    reference = models.CharField(max_length=64, blank=True, db_index=True)
    description = models.TextField(blank=True)
    file = models.FileField(upload_to=document_upload_path)
    original_name = models.CharField(max_length=255, blank=True, default="")
    file_type = models.CharField(max_length=10, blank=True, default="")
    mime_type = models.CharField(max_length=100, blank=True, default="")
    size = models.PositiveBigIntegerField()
    version = models.PositiveIntegerField(default=1)
    sha256 = models.CharField(max_length=64, db_index=True)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    is_trashed = models.BooleanField(default=False, db_index=True)
    trashed_at = models.DateTimeField(null=True, blank=True)
    issuer = models.CharField(max_length=255, blank=True)
    block_number = models.CharField(max_length=32, blank=True)
    network = models.CharField(max_length=64, blank=True)
    transaction_hash = models.CharField(max_length=128, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "sha256"],
                name="uniq_owner_sha256",
            )
        ]
        indexes = [
            models.Index(fields=["owner", "created_at"]),
            models.Index(fields=["owner", "is_trashed"]),
            models.Index(fields=["folder", "is_trashed"]),
        ]

    def __str__(self):
        return self.display_name

    @property
    def display_name(self):
        return self.title or self.original_name or Path(self.file.name).name

    @property
    def extension(self):
        """Lowercase extension without the dot (``pdf``, ``png``, ...)."""

        name = self.original_name or getattr(self.file, "name", "") or ""
        return Path(name).suffix.lower().lstrip(".")

    def save(self, *args, **kwargs):
        """Fill defaults, then give new documents a readable reference code.

        ``DOC-2026-0001`` is easier to type on the verify page than a database
        id, and it is unique per owner because it contains the primary key.
        """

        if self.file and not self.original_name:
            self.original_name = Path(self.file.name).name
        if self.file and not self.mime_type:
            self.mime_type = (
                mimetypes.guess_type(self.original_name or self.file.name)[0]
                or "application/octet-stream"
            )

        super().save(*args, **kwargs)
        if not self.reference:
            year = timezone.localdate(self.created_at).year
            reference = f"DOC-{year}-{self.pk:04d}"
            type(self).objects.filter(pk=self.pk).update(reference=reference)
            self.reference = reference


class DocumentShare(models.Model):
    """Grants another account view or edit access to one document."""

    class Permission(models.TextChoices):
        VIEW = "view", "View"
        EDIT = "edit", "Edit"

    document = models.ForeignKey(
        Document,
        on_delete=models.CASCADE,
        related_name="shares",
    )
    shared_with = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="shared_documents",
    )
    shared_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="shares_created",
    )
    permission = models.CharField(
        max_length=10,
        choices=Permission.choices,
        default=Permission.VIEW,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["document", "shared_with"],
                name="unique_document_share",
            )
        ]

    def __str__(self):
        return f"{self.document} -> {self.shared_with} ({self.permission})"
