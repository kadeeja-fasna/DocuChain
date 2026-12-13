from rest_framework import serializers

from .models import User


class UserSerializer(serializers.ModelSerializer):
    """Shape matches GET /api/me in Frontend/DASHBOARD-API.md."""

    name = serializers.SerializerMethodField()
    joined_at = serializers.DateTimeField(source="date_joined", read_only=True)
    avatar_url = serializers.SerializerMethodField()
    notifications = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "name",
            "email",
            "workspace",
            "role",
            "phone",
            "location",
            "joined_at",
            "avatar_url",
            "notifications",
        ]
        read_only_fields = ["id", "role", "joined_at"]

    def get_name(self, obj):
        return obj.display_name

    def get_avatar_url(self, obj):
        if not obj.avatar:
            return ""
        request = self.context.get("request")
        url = obj.avatar.url
        return request.build_absolute_uri(url) if request else url

    def get_notifications(self, obj):
        return {
            "verification": obj.notify_verification,
            "activity": obj.notify_activity,
            "product": obj.notify_product,
        }
