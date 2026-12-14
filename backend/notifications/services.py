"""Small helpers for writing the dashboard activity feed and notifications."""

from .models import Activity, Notification


def record_activity(user, action, target, document=None):
    """Append one activity row, trimmed to the column width."""

    return Activity.objects.create(
        user=user,
        action=action[:32],
        target=(target or "Document")[:255],
        document=document,
    )


def notify_user(user, *, type, message, document=None):
    """Create one in-app notification; safe to call with a missing user."""

    if user is None:
        return None

    return Notification.objects.create(
        user=user,
        type=type,
        message=(message or "")[:255],
        document=document,
    )
