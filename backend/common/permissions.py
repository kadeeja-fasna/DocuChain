"""Reusable permission classes shared by every app.

Accounts & Auth owns this file. Ask before adding a permission that another
person's app needs, so the name and message stay consistent.
"""

from rest_framework.permissions import BasePermission, SAFE_METHODS


class IsAdmin(BasePermission):
    """Allows only users with role == 'admin'."""

    message = "Administrator access required."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and getattr(user, "is_admin_role", False))


class IsOwnerOrReviewer(BasePermission):
    """Object-level check: the owner, a reviewer or an admin may read/write.

    Objects must expose an ``owner`` attribute (documents.Document does).
    """

    message = "You do not have access to this record."

    def has_object_permission(self, request, view, obj):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if getattr(user, "is_reviewer", False):
            return True
        owner = getattr(obj, "owner", None)
        return owner == user or (owner is not None and owner_id_matches(owner, user))


def owner_id_matches(owner, user):
    return getattr(owner, "pk", None) == user.pk
