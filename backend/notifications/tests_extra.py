"""Tests for notification read state and the activity feed mappings."""

from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from notifications.models import Activity, Notification


class NotificationStateTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="asha", password="pw")
        self.other = User.objects.create_user(username="rahul", password="pw")
        self.client = APIClient()

    def test_unread_count_and_single_read(self):
        first = Notification.objects.create(
            user=self.user,
            type=Notification.Type.VERIFIED,
            message="was verified.",
        )
        Notification.objects.create(
            user=self.user,
            type=Notification.Type.PENDING,
            message="is waiting.",
        )

        self.client.force_login(self.user)
        self.assertEqual(
            self.client.get("/api/notifications/unread-count").data["unread"],
            2,
        )

        read = self.client.post(f"/api/notifications/{first.pk}/read")
        self.assertEqual(read.status_code, 200)
        self.assertTrue(read.data["read"])
        self.assertIsNotNone(Notification.objects.get(pk=first.pk).read_at)
        self.assertEqual(
            self.client.get("/api/notifications/unread-count").data["unread"],
            1,
        )

        all_read = self.client.post("/api/notifications/read")
        self.assertEqual(all_read.status_code, 204)
        self.assertEqual(
            self.client.get("/api/notifications/unread-count").data["unread"],
            0,
        )

    def test_other_users_notifications_are_hidden(self):
        theirs = Notification.objects.create(
            user=self.other,
            type=Notification.Type.PENDING,
            message="is waiting.",
        )
        self.client.force_login(self.user)
        self.assertEqual(self.client.get("/api/notifications").data, [])
        self.assertEqual(
            self.client.post(f"/api/notifications/{theirs.pk}/read").status_code,
            404,
        )

    def test_is_read_filter(self):
        Notification.objects.create(
            user=self.user,
            type=Notification.Type.VERIFIED,
            message="read one",
            read=True,
        )
        Notification.objects.create(
            user=self.user,
            type=Notification.Type.VERIFIED,
            message="unread one",
            read=False,
        )
        self.client.force_login(self.user)

        unread = self.client.get("/api/notifications", {"is_read": "false"})
        self.assertEqual(len(unread.data), 1)
        self.assertEqual(unread.data[0]["message"], "unread one")

    def test_activity_feed_maps_actions_to_dashboard_types(self):
        Activity.objects.create(user=self.user, action="shared", target="Deed.pdf")
        Activity.objects.create(user=self.user, action="verifed", target="Typo.pdf")
        Activity.objects.create(user=self.user, action="verified", target="Degree")

        self.client.force_login(self.user)
        response = self.client.get("/api/activity")
        self.assertEqual(response.status_code, 200)

        by_name = {item["document_name"]: item for item in response.data}
        self.assertEqual(by_name["Deed.pdf"]["type"], "shared")
        self.assertEqual(by_name["Typo.pdf"]["type"], "pending")
        self.assertEqual(by_name["Degree"]["type"], "verified")
        self.assertTrue(by_name["Degree"]["read"])
