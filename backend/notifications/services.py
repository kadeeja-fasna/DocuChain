"""Small helpers for writing the dashboard activity feed."""

from .models import Activity


def record_activity(user, action, target):
    """Append one activity row, trimmed to the column width."""

    return Activity.objects.create(
        user=user,
        action=action[:32],
        target=(target or "Document")[:255],
    )
