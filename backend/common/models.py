"""Models for the common app. Owner: Accounts & Auth."""

from django.db import models


class ContactMessage(models.Model):
    """One message from pages/contact.html. Visible in the Django admin."""

    class Status(models.TextChoices):
        NEW = "new", "New"
        READ = "read", "Read"
        ARCHIVED = "archived", "Archived"

    name = models.CharField(max_length=120)
    email = models.EmailField()
    subject = models.CharField(max_length=160, blank=True)
    message = models.TextField(max_length=5000)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.NEW
    )
    ip_address = models.GenericIPAddressField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "contact message"
        verbose_name_plural = "contact messages"

    def __str__(self):
        return f"{self.name} <{self.email}> — {self.subject or 'no subject'}"
