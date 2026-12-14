"""Admin console endpoints: stats, growth, directory, review queue.

Every view uses ``common.permissions.IsAdmin``, so a signed-in member or
reviewer gets 403 and an anonymous caller gets 401 from the shared exception
handler. The frontend's role guard is only a convenience.
"""

from datetime import datetime, timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from audit.models import AuditLog, log_event
from blockchain.services import approve_document, reject_document
from common.permissions import IsAdmin
from documents.models import Document
from documents.pagination import ContractPagination
from verifications.models import VerificationRecord

from .serializers import (
    AdminUserSerializer,
    serialize_activity,
    serialize_review,
)

ADMIN_ROLE_VALUES = ["admin", "administrator", "owner", "superadmin", "staff"]
EDITABLE_ROLE_VALUES = [User.Role.MEMBER, User.Role.REVIEWER, User.Role.ADMIN]
EDITABLE_STATUS_VALUES = [
    User.Status.ACTIVE,
    User.Status.INVITED,
    User.Status.SUSPENDED,
]
GROWTH_MONTHS = 6


def _month_keys(count=GROWTH_MONTHS):
    """Return the last ``count`` months as ``YYYY-MM`` labels, oldest first."""

    today = timezone.localdate()
    year, month = today.year, today.month
    keys = []
    for _ in range(count):
        keys.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    return list(reversed(keys))


class AdminStatsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        active_documents = Document.objects.filter(is_trashed=False)
        total_documents = active_documents.count()
        verified = active_documents.filter(status=Document.Status.VERIFIED).count()
        since = timezone.now() - timedelta(days=30)

        return Response(
            {
                "users": User.objects.count(),
                "documents": total_documents,
                "pending": active_documents.filter(
                    status=Document.Status.PENDING
                ).count(),
                "verifications": VerificationRecord.objects.count(),
                "verified_rate": (
                    round((verified / total_documents) * 100)
                    if total_documents
                    else 0
                ),
                "new_users": User.objects.filter(date_joined__gte=since).count(),
            }
        )


class AdminGrowthView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        counts = {key: 0 for key in _month_keys()}
        earliest = min(counts) if counts else ""
        if earliest:
            year, month = (int(part) for part in earliest.split("-"))
            start = timezone.make_aware(
                datetime(year, month, 1, 0, 0, 0),
                timezone.get_current_timezone(),
            )
            joined_values = User.objects.filter(
                date_joined__gte=start
            ).values_list("date_joined", flat=True)
            for moment in joined_values:
                key = timezone.localtime(moment).strftime("%Y-%m")
                if key in counts:
                    counts[key] += 1

        return Response(
            {
                "items": [
                    {"month": key, "value": value}
                    for key, value in counts.items()
                ]
            }
        )


class AdminUserListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        users = User.objects.annotate(
            document_count=Count(
                "documents",
                filter=Q(documents__is_trashed=False),
                distinct=True,
            )
        )

        search = (request.query_params.get("search") or "").strip()
        if search:
            users = users.filter(
                Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(username__icontains=search)
                | Q(email__icontains=search)
            )

        role = (request.query_params.get("role") or "all").strip().lower()
        if role == "admin":
            users = users.filter(role__in=ADMIN_ROLE_VALUES)
        elif role in EDITABLE_ROLE_VALUES:
            users = users.filter(role=role)

        state = (request.query_params.get("status") or "all").strip().lower()
        if state == User.Status.ACTIVE:
            users = users.filter(status=User.Status.ACTIVE, is_active=True)
        elif state == User.Status.INVITED:
            users = users.filter(status=User.Status.INVITED)
        elif state == User.Status.SUSPENDED:
            users = users.filter(
                Q(status=User.Status.SUSPENDED) | Q(is_active=False)
            )

        ordering = (request.query_params.get("ordering") or "-joined_at").strip()
        order_map = {
            "joined_at": "date_joined",
            "-joined_at": "-date_joined",
            "name": "first_name",
            "-name": "-first_name",
            "last_active_at": "last_login",
            "-last_active_at": "-last_login",
            "documents": "document_count",
            "-documents": "-document_count",
        }
        users = users.order_by(order_map.get(ordering, "-date_joined"), "-pk")

        paginator = ContractPagination()
        page = paginator.paginate_queryset(users, request, view=self)
        serializer = AdminUserSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class AdminUserDetailView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        payload = request.data or {}

        role_value = payload.get("role", None)
        status_value = payload.get("status", None)
        if role_value is None and status_value is None:
            return Response(
                {"detail": "Send role and/or status."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_role = None
        if role_value is not None:
            new_role = str(role_value).strip().lower()
            if new_role not in EDITABLE_ROLE_VALUES:
                return Response(
                    {"role": ["Use one of: member, reviewer, admin."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        new_status = None
        if status_value is not None:
            new_status = str(status_value).strip().lower()
            if new_status not in EDITABLE_STATUS_VALUES:
                return Response(
                    {"status": ["Use one of: active, invited, suspended."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if user.pk == request.user.pk and new_status != User.Status.ACTIVE:
                return Response(
                    {"detail": "You cannot suspend or deactivate your own account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Never leave the workspace without an administrator who can sign in.
        if user.role == User.Role.ADMIN:
            loses_admin = new_role is not None and new_role != User.Role.ADMIN
            blocked = new_status in {User.Status.SUSPENDED, User.Status.INVITED}
            if loses_admin or blocked:
                remaining = (
                    User.objects.filter(
                        role=User.Role.ADMIN,
                        is_active=True,
                    )
                    .exclude(pk=user.pk)
                    .count()
                )
                if remaining == 0:
                    return Response(
                        {
                            "detail": (
                                "This is the last active administrator. "
                                "Promote another account first."
                            )
                        },
                        status=status.HTTP_409_CONFLICT,
                    )

        old_role = user.role
        old_status = user.status
        changed = []

        if new_role is not None and new_role != old_role:
            user.role = new_role
            changed.append("role")
        if new_status is not None and new_status != old_status:
            user.status = new_status
            user.is_active = new_status == User.Status.ACTIVE
            changed.append("status")

        if not changed:
            return Response(AdminUserSerializer(user).data)

        user.save(update_fields=["role", "status", "is_active"])

        action = (
            "account.role_changed"
            if "role" in changed
            else "account.status_changed"
        )
        log_event(
            actor=request.user,
            action=action,
            target=user.display_name,
            reference=str(user.pk),
            description=(
                f"Role {old_role} -> {user.role}; "
                f"status {old_status} -> {user.status}."
            ),
        )
        return Response(AdminUserSerializer(user).data)


class ReviewQueueView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        value = (request.query_params.get("status") or "pending").strip().lower()
        documents = Document.objects.select_related("owner").filter(
            is_trashed=False
        )

        if value == "all":
            pass
        elif value in dict(Document.Status.choices):
            documents = documents.filter(status=value)
        else:
            documents = documents.filter(status=Document.Status.PENDING)

        documents = documents.order_by("-created_at")
        paginator = ContractPagination()
        page = paginator.paginate_queryset(documents, request, view=self)
        return paginator.get_paginated_response(
            [serialize_review(document) for document in page]
        )


class ReviewDecisionView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, pk):
        decision = str(request.data.get("decision", "")).strip().lower()
        if decision not in {"approved", "rejected"}:
            return Response(
                {"decision": ["Use 'approved' or 'rejected'."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            document = get_object_or_404(
                Document.objects.select_for_update().select_related("owner"),
                pk=pk,
            )
            if document.status != Document.Status.PENDING:
                return Response(
                    {
                        "detail": (
                            "This review was already decided. "
                            "Reload the queue for the current state."
                        )
                    },
                    status=status.HTTP_409_CONFLICT,
                )

            note = str(request.data.get("note", "")).strip()
            if decision == "approved":
                approve_document(document, actor=request.user, note=note)
            else:
                reject_document(document, actor=request.user, note=note)

        document.refresh_from_db()
        return Response(serialize_review(document))


class AdminActivityView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        logs = AuditLog.objects.select_related("actor").order_by("-created_at")[:25]
        return Response({"items": [serialize_activity(log) for log in logs]})
