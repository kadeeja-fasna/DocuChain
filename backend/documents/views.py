"""Document endpoints: list, upload, stats, detail and verification.

URLs are declared in documents/urls.py and included under /api/ by
config/urls.py, so none of the paths below contain "/api" or a trailing slash.
"""

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from common.permissions import IsOwnerOrReviewer
from notifications.models import Notification
from notifications.services import record_activity
from verifications.models import VerificationRecord

from . import services
from .models import Document
from .pagination import ContractPagination
from .serializers import (
    DocumentDetailSerializer,
    DocumentListSerializer,
    DocumentUploadSerializer,
    DocumentVerifySerializer,
)

NOTIFICATION_MESSAGES = {
    "verified": "was verified and anchored on-chain.",
    "pending": "is waiting for reviewer approval.",
    "rejected": "failed verification. The hash does not match.",
}


class DocumentListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        """Only the signed-in user's documents, newest first."""

        documents = Document.objects.filter(owner=request.user)

        search = (request.query_params.get("search") or "").strip()
        if search:
            documents = documents.filter(
                Q(title__icontains=search) | Q(original_name__icontains=search)
            )

        status_filter = (request.query_params.get("status") or "all").lower()
        if status_filter in dict(Document.Status.choices):
            documents = documents.filter(status=status_filter)

        paginator = ContractPagination()
        page = paginator.paginate_queryset(documents, request, view=self)
        serializer = DocumentListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        """Multipart upload. The server hashes and stores the file itself."""

        serializer = DocumentUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            document = services.create_document(
                request.user, serializer.validated_data
            )
        except services.InvalidUpload as error:
            return Response(
                {"file": [str(error)]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except services.DuplicateDocument as error:
            payload = {"detail": "You have already uploaded this file."}
            if error.document_id:
                payload["document_id"] = error.document_id
            return Response(payload, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            DocumentDetailSerializer(document).data,
            status=status.HTTP_201_CREATED,
        )


class DocumentStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        counts = Document.objects.filter(owner=request.user).aggregate(
            total=Count("pk"),
            verified=Count("pk", filter=Q(status=Document.Status.VERIFIED)),
            pending=Count("pk", filter=Q(status=Document.Status.PENDING)),
            rejected=Count("pk", filter=Q(status=Document.Status.REJECTED)),
        )
        # Sharing is not part of this milestone; the key is part of the contract.
        counts["shared"] = 0
        return Response(counts)


class DocumentDetailView(APIView):
    """The owner, a reviewer or an admin may read one document."""

    permission_classes = [IsAuthenticated, IsOwnerOrReviewer]

    def get(self, request, pk):
        document = get_object_or_404(
            Document.objects.select_related("owner"), pk=pk
        )
        self.check_object_permissions(request, document)
        return Response(DocumentDetailSerializer(document).data)


class DocumentVerifyView(APIView):
    """Compare an uploaded file with the signed-in user's stored documents.

    The file is hashed and discarded. Verification never changes a document's
    status: it only records what was found.
    """

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        serializer = DocumentVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        upload = serializer.validated_data["file"]
        try:
            file_type = services.validate_upload(upload)
        except services.InvalidUpload as error:
            return Response(
                {"file": [str(error)]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        digest = services.file_hash(upload)
        reference = (serializer.validated_data.get("reference") or "").strip()
        submitted_name = services.safe_name(upload)
        method = VerificationRecord.Method.REFERENCE if reference else VerificationRecord.Method.UPLOAD

        document = None
        if reference:
            document = (
                Document.objects.select_related("owner")
                .filter(owner=request.user, reference__iexact=reference)
                .first()
            )
        else:
            document = (
                Document.objects.select_related("owner")
                .filter(owner=request.user, sha256=digest)
                .first()
            )

        if document is None:
            result = VerificationRecord.Result.NOT_FOUND
            message = (
                "No record matches that file and verification code."
                if reference
                else "No verification record matches this file yet."
            )
        elif reference and document.sha256 != digest:
            result = VerificationRecord.Result.REJECTED
            message = (
                "The file does not match the record on chain. "
                "It may have been altered."
            )
        else:
            result = document.status
            message = services.status_message(document.status)

        VerificationRecord.objects.create(
            verifier=request.user,
            document=document,
            submitted_name=submitted_name,
            submitted_hash=digest,
            file_type=file_type,
            method=method,
            result=result,
            notes=message,
        )

        if document is not None:
            Notification.objects.create(
                user=request.user,
                document=document,
                type=result,
                message=NOTIFICATION_MESSAGES.get(result, "was checked."),
            )

        record_activity(
            request.user,
            result,
            document.display_name if document else submitted_name,
        )

        payload = {
            "status": result,
            "name": document.display_name if document else submitted_name,
            "file_type": document.file_type if document else file_type,
            "size": document.size if document else upload.size,
            "reference": document.reference if document else reference,
            "category": document.category if document else "",
            "fingerprint": digest,
            "owner": document.owner.display_name if document else "",
            "issuer": document.issuer if document else "",
            "uploaded_at": (
                document.created_at.date().isoformat() if document else ""
            ),
            "verified_at": (
                document.verified_at.date().isoformat()
                if document and document.verified_at
                else ""
            ),
            "block_number": document.block_number if document else "",
            "network": document.network if document else "",
            "message": message,
            "detail_url": (
                f"document-details.html?id={document.pk}" if document else ""
            ),
        }
        return Response(payload)
