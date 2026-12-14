"""Verification history endpoints: list and aggregate stats."""

from datetime import datetime, time

from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from documents.pagination import ContractPagination

from .models import VerificationRecord
from .serializers import VerificationRecordSerializer


def _parse_boundary(value, end_of_day=False):
    """Accept a full ISO datetime or a date-only value for ?from/?to."""

    if not value:
        return None
    moment = parse_datetime(value)
    if moment is None:
        day = parse_date(value)
        if day is None:
            return None
        moment = datetime.combine(day, time.max if end_of_day else time.min)
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment, timezone.get_current_timezone())
    return moment


class VerificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        records = (
            VerificationRecord.objects.filter(
                Q(verifier=request.user) | Q(document__owner=request.user)
            )
            .select_related("document", "document__owner")
            .distinct()
        )

        search = (request.query_params.get("search") or "").strip()
        if search:
            records = records.filter(
                Q(submitted_name__icontains=search)
                | Q(submitted_hash__icontains=search)
                | Q(document__title__icontains=search)
                | Q(document__reference__icontains=search)
            )

        status_filter = (request.query_params.get("status") or "all").lower()
        if status_filter in dict(VerificationRecord.Result.choices):
            records = records.filter(result=status_filter)

        start = _parse_boundary(request.query_params.get("from"))
        if start is not None:
            records = records.filter(created_at__gte=start)

        end = _parse_boundary(request.query_params.get("to"), end_of_day=True)
        if end is not None:
            records = records.filter(created_at__lte=end)

        paginator = ContractPagination()
        page = paginator.paginate_queryset(records, request, view=self)
        serializer = VerificationRecordSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class VerificationStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        counts = (
            VerificationRecord.objects.filter(
                Q(verifier=request.user) | Q(document__owner=request.user)
            )
            .distinct()
            .aggregate(
                total=Count("pk"),
                verified=Count(
                    "pk", filter=Q(result=VerificationRecord.Result.VERIFIED)
                ),
                pending=Count(
                    "pk", filter=Q(result=VerificationRecord.Result.PENDING)
                ),
                rejected=Count(
                    "pk", filter=Q(result=VerificationRecord.Result.REJECTED)
                ),
                not_found=Count(
                    "pk", filter=Q(result=VerificationRecord.Result.NOT_FOUND)
                ),
            )
        )
        return Response(counts)
