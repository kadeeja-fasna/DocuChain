"""JSON shapes for notifications and the activity feed.

Both follow ``Frontend/DASHBOARD-API.md``: ``type`` is one of
``verified | pending | shared | rejected`` and notifications also expose
``read``.
"""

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
    "updated": "pending",
    "verified": "verified",
    "rejected": "rejected",
    "not_found": "rejected",
    "shared": "shared",
    "share_removed": "shared",
    "trashed": "pending",
    "restored": "pending",
    "deleted": "pending",
    "downloaded": "pending",
    "folder_created": "pending",
    "folder_updated": "pending",
    "folder_deleted": "pending",
}

ACTION_MESSAGES = {
    "uploaded": "was uploaded and fingerprinted.",
    "updated": "was updated.",
    "verified": "was verified successfully.",
    "rejected": "failed verification.",
    "not_found": "was checked and no record was found.",
    "shared": "was shared with someone.",
    "share_removed": "is no longer shared with someone.",
    "trashed": "was moved to trash.",
    "restored": "was restored from trash.",
    "deleted": "was permanently deleted.",
    "downloaded": "was downloaded.",
    "folder_created": "A folder was created.",
    "folder_updated": "A folder was renamed.",
    "folder_deleted": "A folder was deleted.",
}


class ActivitySerializer(serializers.ModelSerializer):
    document_name = serializers.SerializerMethodField()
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

    def get_document_name(self, activity):
        if activity.document is not None:
            return activity.document.display_name
        return activity.target or "Document"

    def get_message(self, activity):
        return ACTION_MESSAGES.get(activity.action, "was processed.")

    def get_type(self, activity):
        return ACTION_TYPES.get(activity.action, "pending")

    def get_read(self, activity):
        return True
