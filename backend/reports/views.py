"""Reports and audit-log endpoints for the admin console.

All views are read-only and admin-only. The numbers are computed from the
real rows written by the other apps: ``Document``, ``VerificationRecord``,
``Anchor`` and ``AuditLog``. Nothing here is randomised, so the summary and
the activity chart always agree with the log list.
"""

from datetime import datetime, time, timedelta

from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.models import AuditLog
from blockchain.models import Anchor
from common.permissions import IsAdmin
from documents.models import Document
from documents.pagination import ContractPagination
from verifications.models import VerificationRecord

MAX_DAYS = 366
DEFAULT_DAYS = 30


def _clamp_days(value, default=DEFAULT_DAYS):
    try:
        days = int(value)
    except (TypeError, ValueError):
        return default
    return max(1, min(MAX_DAYS, days))


def _aware_day(day, end_of_day=False):
    moment = datetime.combine(day, time.max if end_of_day else time.min)
    return timezone.make_aware(moment, timezone.get_current_timezone())


def _period(days):
    """Return (start_date, end_date, start_datetime, end_datetime)."""

    end = timezone.localdate()
    start = end - timedelta(days=days - 1)
    return start, end, _aware_day(start), _aware_day(end, end_of_day=True)


def _metrics(start, end):
    verification_counts = VerificationRecord.objects.filter(
        created_at__range=(start, end)
    ).aggregate(
        verifications=Count("pk"),
        verified=Count(
            "pk", filter=Q(result=VerificationRecord.Result.VERIFIED)
        ),
        rejected=Count(
            "pk", filter=Q(result=VerificationRecord.Result.REJECTED)
        ),
    )

    uploaded = Document.objects.filter(created_at__range=(start, end)).count()
    anchored = Anchor.objects.filter(
        anchored_at__range=(start, end),
        status=Anchor.Status.ANCHORED,
    ).count()
    active_users = (
        AuditLog.objects.filter(
            created_at__range=(start, end),
            actor__isnull=False,
        )
        .values("actor_id")
        .distinct()
        .count()
    )

    verifications = verification_counts["verifications"] or 0
    verified = verification_counts["verified"] or 0
    rejected = verification_counts["rejected"] or 0
    decided = verified + rejected

    return {
        "verifications": verifications,
        "verified": verified,
        "rejected": rejected,
        "approval_rate": round((verified / decided) * 100) if decided else 0,
        "documents_uploaded": uploaded,
        "documents_anchored": anchored,
        "active_users": active_users,
    }


class ReportSummaryView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        days = _clamp_days(request.query_params.get("days"))
        start, end, start_dt, end_dt = _period(days)
        current = _metrics(start_dt, end_dt)

        previous_end = start - timedelta(days=1)
        previous_start = previous_end - timedelta(days=days - 1)
        previous = _metrics(
            _aware_day(previous_start),
            _aware_day(previous_end, end_of_day=True),
        )

        return Response(
            {
                "from": start.isoformat(),
                "to": end.isoformat(),
                "verifications": current["verifications"],
                "verified": current["verified"],
                "rejected": current["rejected"],
                "pending": Document.objects.filter(
                    status=Document.Status.PENDING,
                    is_trashed=False,
                ).count(),
                "approval_rate": current["approval_rate"],
                "documents_uploaded": current["documents_uploaded"],
                "documents_anchored": current["documents_anchored"],
                "active_users": current["active_users"],
                "previous": previous,
            }
        )


def _bucket_date(day, interval):
    if interval == "week":
        return day - timedelta(days=day.weekday())
    return day


def _bucket_keys(start, end, interval):
    keys = []
    current = _bucket_date(start, interval)
    step = timedelta(days=7 if interval == "week" else 1)
    while current <= end:
        keys.append(current)
        current += step
    return keys


class ReportActivityView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        days = _clamp_days(request.query_params.get("days"))
        interval = (
            "week"
            if (request.query_params.get("interval") or "").strip().lower()
            == "week"
            else "day"
        )
        start, end, start_dt, end_dt = _period(days)

        buckets = {
            key.isoformat(): {
                "date": key.isoformat(),
                "verified": 0,
                "rejected": 0,
                "uploaded": 0,
                "anchored": 0,
            }
            for key in _bucket_keys(start, end, interval)
        }

        def add(moment, field):
            day = timezone.localtime(moment).date()
            key = _bucket_date(day, interval).isoformat()
            bucket = buckets.get(key)
            if bucket is not None:
                bucket[field] += 1

        for moment, result in VerificationRecord.objects.filter(
            created_at__range=(start_dt, end_dt)
        ).values_list("created_at", "result"):
            if result == VerificationRecord.Result.VERIFIED:
                add(moment, "verified")
            elif result == VerificationRecord.Result.REJECTED:
                add(moment, "rejected")

        for moment in Document.objects.filter(
            created_at__range=(start_dt, end_dt)
        ).values_list("created_at", flat=True):
            add(moment, "uploaded")

        for moment in Anchor.objects.filter(
            anchored_at__range=(start_dt, end_dt),
            status=Anchor.Status.ANCHORED,
        ).values_list("anchored_at", flat=True):
            add(moment, "anchored")

        return Response(
            {
                "interval": interval,
                "items": list(buckets.values()),
            }
        )


def _log_queryset(request, include_search=True):
    logs = AuditLog.objects.all()

    start_value = (request.query_params.get("from") or "").strip()
    end_value = (request.query_params.get("to") or "").strip()
    start_day = parse_date(start_value) if start_value else None
    end_day = parse_date(end_value) if end_value else None
    if start_day is not None:
        logs = logs.filter(created_at__gte=_aware_day(start_day))
    if end_day is not None:
        logs = logs.filter(created_at__lte=_aware_day(end_day, end_of_day=True))

    if not include_search:
        return logs

    category = (request.query_params.get("category") or "all").strip().lower()
    if category in dict(AuditLog.Category.choices):
        logs = logs.filter(category=category)

    status_value = (request.query_params.get("status") or "all").strip().lower()
    if status_value in dict(AuditLog.Status.choices):
        logs = logs.filter(status=status_value)

    search = (request.query_params.get("search") or "").strip()
    if search:
        logs = logs.filter(
            Q(actor_name__icontains=search)
            | Q(action__icontains=search)
            | Q(action_label__icontains=search)
            | Q(category__icontains=search)
            | Q(target__icontains=search)
            | Q(reference__icontains=search)
            | Q(description__icontains=search)
            | Q(ip_address__icontains=search)
        )

    return logs


def serialize_log(log):
    return {
        "id": log.pk,
        "timestamp": log.created_at.isoformat() if log.created_at else None,
        "actor": log.actor_name or "System",
        "actor_role": log.actor_role,
        "action": log.action,
        "action_label": log.action_label,
        "category": log.category,
        "target": log.target,
        "reference": log.reference,
        "status": log.status,
        "ip": log.ip_address or "",
        "description": log.description,
    }


class AuditLogListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        logs = _log_queryset(request).order_by("-created_at", "-pk")
        paginator = ContractPagination()
        page = paginator.paginate_queryset(logs, request, view=self)
        return paginator.get_paginated_response(
            [serialize_log(log) for log in page]
        )


class AuditLogStatsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        logs = _log_queryset(request, include_search=False)
        counts = logs.aggregate(
            total=Count("pk"),
            success=Count("pk", filter=Q(status=AuditLog.Status.SUCCESS)),
            warning=Count("pk", filter=Q(status=AuditLog.Status.WARNING)),
            failed=Count("pk", filter=Q(status=AuditLog.Status.FAILED)),
        )
        return Response(counts)
