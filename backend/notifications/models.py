"""Notifications and the dashboard activity feed.

``Notification`` follows Person B's original model (typed, read state, optional
document). ``Activity`` is the permanent audit trail shown in the dashboard
"Verification activity" panel and now links to the document when one exists.
"""

from django.conf import settings
from django.db import models


class Notification(models.Model):
    class Type(models.TextChoices):
        VERIFIED = "verified", "Verified"
        PENDING = "pending", "Pending"
        SHARED = "shared", "Shared"
        REJECTED = "rejected", "Rejected"
        SYSTEM = "system", "System"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notifications",
    )
    type = models.CharField(max_length=16, choices=Type.choices)
    message = models.CharField(max_length=255)
    read = models.BooleanField(default=False, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "read", "created_at"]),
        ]

    def __str__(self):
        return f"{self.user} - {self.type}"


class Activity(models.Model):
    """Permanent feed; unlike a notification it has no read state."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="activity",
    )
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity",
    )
    action = models.CharField(max_length=32)
    target = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "created_at"]),
        ]

    def __str__(self):
        return f"{self.user} - {self.action} {self.target}"
