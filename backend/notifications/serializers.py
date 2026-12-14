"""JSON shapes for notifications and the activity feed."""

from rest_framework import serializers

from .models import Activity, Notification


class NotificationSerializer(serializers.ModelSerializer):
    document_name = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = (
            "id",
            "document_name",
            "message",
            "type",
            "read",
            "created_at",
        )

    def get_document_name(self, notification):
        if notification.document is not None:
            return notification.document.display_name
        return "Document"


ACTION_TYPES = {
    "uploaded": "pending",
    "verified": "verified",
    "rejected": "rejected",
    "not_found": "rejected",
}

ACTION_MESSAGES = {
    "uploaded": "was uploaded and fingerprinted.",
    "verified": "was verified successfully.",
    "rejected": "failed verification.",
    "not_found": "was checked and no record was found.",
}


class ActivitySerializer(serializers.ModelSerializer):
    document_name = serializers.CharField(source="target", read_only=True)
    message = serializers.SerializerMethodField()
    type = serializers.SerializerMethodField()
    read = serializers.SerializerMethodField()

    class Meta:
        model = Activity
        fields = (
            "id",
            "document_name",
            "message",
            "type",
            "read",
            "created_at",
        )

    def get_message(self, activity):
        return ACTION_MESSAGES.get(activity.action, "was processed.")

    def get_type(self, activity):
        return ACTION_TYPES.get(activity.action, "pending")

    def get_read(self, activity):
        return True
