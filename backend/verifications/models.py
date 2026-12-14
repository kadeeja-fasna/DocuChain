"""One row for every verification check, including checks that found nothing."""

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
    result = models.CharField(max_length=12, choices=Result.choices, db_index=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["verifier", "created_at"]),
        ]

    def __str__(self):
        return f"{self.submitted_name} - {self.result}"
