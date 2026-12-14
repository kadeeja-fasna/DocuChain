"""Append-only audit trail for the whole workspace.

Every endpoint that changes something important calls :func:`log_event`:
uploads, downloads, verification checks, review decisions, role/status edits,
sign-ins and sign-outs. The reports and admin log pages read these rows; the
API never accepts a client-supplied entry and nothing here is editable from
the dashboard.

The module also exposes the function from ``audit.models`` because
``common.management.commands.seed`` imports it from there.
"""

from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    """One immutable record of an action performed in DocuChain."""

    class Category(models.TextChoices):
        DOCUMENT = "document", "Document"
        VERIFICATION = "verification", "Verification"
        ACCOUNT = "account", "Account"
        AUTH = "auth", "Authentication"
        REPORT = "report", "Report"
        SETTINGS = "settings", "Settings"
        SYSTEM = "system", "System"

    class Status(models.TextChoices):
        SUCCESS = "success", "Success"
        WARNING = "warning", "Warning"
        FAILED = "failed", "Failed"

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_logs",
    )
    # Snapshot the name and role so the log still reads correctly after a
    # rename, a role change or an account deletion.
    actor_name = models.CharField(max_length=150, blank=True, default="")
    actor_role = models.CharField(max_length=20, blank=True, default="")
    action = models.CharField(max_length=64, db_index=True)
    action_label = models.CharField(max_length=128, blank=True, default="")
    category = models.CharField(
        max_length=20,
        choices=Category.choices,
        default=Category.SYSTEM,
        db_index=True,
    )
    target = models.CharField(max_length=255, blank=True, default="")
    reference = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.SUCCESS,
        db_index=True,
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    description = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["category", "created_at"]),
            models.Index(fields=["status", "created_at"]),
            models.Index(fields=["actor", "created_at"]),
        ]
        verbose_name = "audit log entry"
        verbose_name_plural = "audit log"

    def __str__(self):
        return f"{self.action} by {self.actor_name or 'System'}"


ACTION_LABELS = {
    "document.upload": "Document uploaded",
    "document.download": "Document downloaded",
    "document.updated": "Document updated",
    "document.deleted": "Document deleted",
    "document.trashed": "Document moved to trash",
    "document.restored": "Document restored",
    "document.purged": "Document permanently deleted",
    "document.shared": "Document shared",
    "document.unshared": "Sharing removed",
    "verification.verified": "Document approved",
    "verification.rejected": "Verification rejected",
    "verification.checked": "Verification checked",
    "verification.not_found": "Verification found no record",
    "account.role_changed": "Role changed",
    "account.status_changed": "Account status changed",
    "account.created": "Account created",
    "account.invited": "Account invited",
    "account.suspended": "Account suspended",
    "account.reactivated": "Account restored",
    "auth.login": "Signed in",
    "auth.logout": "Signed out",
    "auth.failed": "Sign-in failed",
    "report.exported": "Report exported",
    "settings.updated": "Settings updated",
    "seed": "Demo data seeded",
}

WARNING_ACTIONS = {
    "document.deleted",
    "document.purged",
    "document.trashed",
    "verification.rejected",
    "verification.not_found",
    "account.suspended",
}

FAILED_ACTIONS = {"auth.failed"}


def infer_category(action):
    """Map an action code to one of the six contract categories."""

    value = str(action or "").lower()
    if value.startswith(("verification.", "verify")):
        return AuditLog.Category.VERIFICATION
    if value.startswith(("document.", "upload", "folder.")):
        return AuditLog.Category.DOCUMENT
    if value.startswith(("account.", "user.")):
        return AuditLog.Category.ACCOUNT
    if value.startswith(("auth.", "login", "logout")):
        return AuditLog.Category.AUTH
    if value.startswith(("report.", "export")):
        return AuditLog.Category.REPORT
    if value.startswith(("settings.", "setting.")):
        return AuditLog.Category.SETTINGS
    return AuditLog.Category.SYSTEM


def log_event(
    actor=None,
    action="event",
    *,
    target="",
    reference="",
    description="",
    category=None,
    status=None,
    action_label="",
    ip_address=None,
):
    """Append one audit row and return it.

    ``actor`` may be ``None`` (for example a failed login where the account is
    unknown). ``category`` and ``status`` are inferred from the action code
    when the caller does not pass them explicitly.
    """

    action = str(action or "event")[:64]
    label = action_label or ACTION_LABELS.get(action, action.replace(".", " ").title())

    if status is None:
        if action in FAILED_ACTIONS:
            status = AuditLog.Status.FAILED
        elif action in WARNING_ACTIONS:
            status = AuditLog.Status.WARNING
        else:
            status = AuditLog.Status.SUCCESS

    return AuditLog.objects.create(
        actor=actor if getattr(actor, "pk", None) else None,
        actor_name=(getattr(actor, "display_name", "") or "")[:150],
        actor_role=(getattr(actor, "role", "") or "")[:20],
        action=action,
        action_label=label[:128],
        category=category or infer_category(action),
        target=(target or "")[:255],
        reference=(reference or "")[:64],
        status=status,
        ip_address=ip_address or None,
        description=(description or "")[:5000],
    )


def log_request_event(request, action, **kwargs):
    """Convenience wrapper that pulls the actor and IP from a request."""

    from common.ratelimit import client_ip

    actor = getattr(request, "user", None)
    if actor is not None and not getattr(actor, "is_authenticated", False):
        actor = None
    return log_event(actor=actor, action=action, ip_address=client_ip(request), **kwargs)
