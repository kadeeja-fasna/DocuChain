"""Notification and activity endpoints."""

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Activity, Notification
from .serializers import ActivitySerializer, NotificationSerializer


class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        notifications = (
            Notification.objects.filter(user=request.user)
            .select_related("document")
            .order_by("-created_at")[:50]
        )
        return Response(NotificationSerializer(notifications, many=True).data)


class NotificationReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        Notification.objects.filter(user=request.user, read=False).update(read=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ActivityListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        activity = Activity.objects.filter(user=request.user).order_by(
            "-created_at"
        )[:50]
        return Response(ActivitySerializer(activity, many=True).data)
