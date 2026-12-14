"""Notification and activity endpoints."""

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Activity, Notification
from .serializers import ActivitySerializer, NotificationSerializer


def user_notifications(user):
    return Notification.objects.filter(user=user).select_related("document")


class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        notifications = user_notifications(request.user).order_by("-created_at")

        is_read = request.query_params.get("is_read")
        if is_read is not None:
            if is_read.lower() in {"1", "true", "yes"}:
                notifications = notifications.filter(read=True)
            elif is_read.lower() in {"0", "false", "no"}:
                notifications = notifications.filter(read=False)

        return Response(
            NotificationSerializer(notifications[:100], many=True).data
        )


class NotificationReadView(APIView):
    """Marks every notification for the signed-in user as read."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        user_notifications(request.user).filter(read=False).update(
            read=True,
            read_at=timezone.now(),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class NotificationReadOneView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        notification = get_object_or_404(
            user_notifications(request.user),
            pk=pk,
        )
        if not notification.read:
            notification.read = True
            notification.read_at = timezone.now()
            notification.save(update_fields=["read", "read_at"])
        return Response(NotificationSerializer(notification).data)


class NotificationUnreadCountView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        count = user_notifications(request.user).filter(read=False).count()
        return Response({"unread": count})


class ActivityListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        activity = (
            Activity.objects.filter(user=request.user)
            .select_related("document")
            .order_by("-created_at")[:100]
        )
        return Response(ActivitySerializer(activity, many=True).data)
