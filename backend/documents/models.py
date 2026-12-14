"""Document storage and ownership.

Owner: Person B. Every uploaded file belongs to exactly one user, stores the
SHA-256 fingerprint of its bytes, and starts in the "pending" state until a
reviewer approves or rejects it.
"""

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
    title = models.CharField(max_length=255)
    category = models.CharField(max_length=20, choices=Category.choices)
    reference = models.CharField(max_length=64, blank=True, db_index=True)
    description = models.TextField(blank=True)
    file = models.FileField(upload_to=document_upload_path)
    original_name = models.CharField(max_length=255, blank=True, default="")
    file_type = models.CharField(max_length=10, blank=True, default="")
    size = models.PositiveBigIntegerField()
    sha256 = models.CharField(max_length=64, db_index=True)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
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
        ]

    def __str__(self):
        return self.display_name

    @property
    def display_name(self):
        return self.title or self.original_name or Path(self.file.name).name

    def save(self, *args, **kwargs):
        """Save, then give new documents a readable reference code.

        ``DOC-2026-0001`` is easier to type on the verify page than a database
        id, and it is unique per owner because it contains the primary key.
        """

        super().save(*args, **kwargs)
        if not self.reference:
            year = timezone.localdate(self.created_at).year
            reference = f"DOC-{year}-{self.pk:04d}"
            type(self).objects.filter(pk=self.pk).update(reference=reference)
            self.reference = reference
