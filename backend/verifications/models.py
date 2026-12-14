"""One row for every verification check, including checks that found nothing.

The fields ``expected_hash``, ``actual_hash``, ``source`` and ``file_name``
come from Person B's ``core`` app. The ``result`` field keeps the dashboard
vocabulary (verified / pending / rejected / not_found).
"""

from django.conf import settings
from django.db import models


class VerificationRecord(models.Model):
    class Result(models.TextChoices):
        VERIFIED = "verified", "Verified"
        PENDING = "pending", "Pending"
        REJECTED = "rejected", "Rejected"
        NOT_FOUND = "not_found", "Not found"

    class Method(models.TextChoices):
        UPLOAD = "upload", "Upload"
        REFERENCE = "reference", "Reference"

    class Source(models.TextChoices):
        STORED_FILE = "stored_file", "Stored file"
        UPLOADED_FILE = "uploaded_file", "Uploaded file"

    verifier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="verification_records",
    )
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="verification_records",
    )
    submitted_name = models.CharField(max_length=255)
    submitted_hash = models.CharField(max_length=64)
    file_type = models.CharField(max_length=10)
    method = models.CharField(max_length=16, choices=Method.choices)
    source = models.CharField(
        max_length=20,
        choices=Source.choices,
        blank=True,
        default="",
    )
    expected_hash = models.CharField(max_length=64, blank=True, default="")
    actual_hash = models.CharField(max_length=64, blank=True, default="")
    file_name = models.CharField(max_length=255, blank=True, default="")
    result = models.CharField(
        max_length=12,
        choices=Result.choices,
        db_index=True,
    )
    notes = models.TextField(blank=True)
    # Person C fills this in once the document hash is anchored on chain.
    blockchain_tx_hash = models.CharField(
        max_length=255,
        blank=True,
        default="",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["verifier", "created_at"]),
            models.Index(fields=["document", "created_at"]),
            models.Index(fields=["result", "created_at"]),
        ]

    def __str__(self):
        return f"{self.submitted_name} - {self.result}"
