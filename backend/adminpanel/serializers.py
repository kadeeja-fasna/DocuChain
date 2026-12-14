"""JSON shapes for the admin console (Person C)."""

from django.utils import timezone
from rest_framework import serializers

from accounts.models import User
from documents.models import Document


class AdminUserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()
    joined_at = serializers.SerializerMethodField()
    last_active_at = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "name",
            "email",
            "role",
            "status",
            "documents",
            "joined_at",
            "last_active_at",
        )

    def get_name(self, user):
        return user.display_name

    def get_status(self, user):
        value = getattr(user, "status", "") or User.Status.ACTIVE
        # Keep old databases and tests that only set `is_active` readable.
        if value == User.Status.ACTIVE and not user.is_active:
            return User.Status.SUSPENDED
        return value

    def get_documents(self, user):
        count = getattr(user, "document_count", None)
        if count is not None:
            return count
        return user.documents.filter(is_trashed=False).count()

    def get_joined_at(self, user):
        # The contract asks for a plain YYYY-MM-DD date here, so convert the
        # stored datetime explicitly instead of letting DateField coerce it.
        if not user.date_joined:
            return None
        return timezone.localtime(user.date_joined).date().isoformat()

    def get_last_active_at(self, user):
        moment = user.last_login or user.date_joined
        return moment.isoformat() if moment else None


# Higher-risk categories are surfaced first in the reviewer queue.
RISK_BY_CATEGORY = {
    Document.Category.PROPERTY: "high",
    Document.Category.FINANCIAL: "elevated",
    Document.Category.LEGAL: "elevated",
    Document.Category.MEDICAL: "elevated",
}


def serialize_review(document):
    return {
        "id": document.pk,
        "name": document.display_name,
        "owner": document.owner.display_name,
        "reference": document.reference,
        "category": document.category,
        "risk": RISK_BY_CATEGORY.get(document.category, "standard"),
        "submitted_at": document.created_at.isoformat() if document.created_at else None,
        "status": document.status,
    }


def serialize_activity(log):
    # The dashboard timeline understands review / user / document / system,
    # while the audit log stores narrower categories.
    type_map = {
        "verification": "review",
        "account": "user",
        "auth": "user",
    }
    return {
        "id": log.pk,
        "actor": log.actor_name or "System",
        "action": log.action_label or log.action,
        "target": log.target,
        "type": type_map.get(log.category, log.category),
        "created_at": log.created_at.isoformat() if log.created_at else None,
    }
