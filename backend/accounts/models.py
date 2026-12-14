from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Single user model for every role. Set AUTH_USER_MODEL before migrating."""

    class Role(models.TextChoices):
        MEMBER = "member", "Member"
        REVIEWER = "reviewer", "Reviewer"
        ADMIN = "admin", "Admin"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        INVITED = "invited", "Invited"
        SUSPENDED = "suspended", "Suspended"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.MEMBER)
    # The admin directory's account state. It is kept in sync with the Django
    # `is_active` flag so the old authentication behaviour still works.
    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    workspace = models.CharField(max_length=120, default="Personal workspace")
    phone = models.CharField(max_length=30, blank=True)
    location = models.CharField(max_length=120, blank=True)
    avatar = models.ImageField(upload_to="avatars/", blank=True, null=True)

    notify_verification = models.BooleanField(default=True)
    notify_activity = models.BooleanField(default=True)
    notify_product = models.BooleanField(default=False)

    @property
    def display_name(self):
        return self.get_full_name() or self.username

    @property
    def is_reviewer(self):
        return self.role in {self.Role.REVIEWER, self.Role.ADMIN}

    @property
    def is_admin_role(self):
        return self.role == self.Role.ADMIN

    def __str__(self):
        return f"{self.display_name} ({self.role})"
