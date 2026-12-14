"""Document, folder and sharing endpoints.

URLs are declared in documents/urls.py and included under /api/ by
config/urls.py, so none of the paths below contain "/api" or a trailing slash.

The contract endpoints (list, upload, stats, detail, verify) keep the exact
shape from ``Frontend/DASHBOARD-API.md``. Folders, sharing, trash and
per-document verification are Person B's extra features, ported from her
``core`` app.
"""

import mimetypes

from django.contrib.auth import get_user_model
from django.db import IntegrityError
from django.db.models import Count, Q, Sum
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.models import log_request_event
from notifications.models import Notification
from notifications.services import notify_user, record_activity
from verifications.models import VerificationRecord
from verifications.serializers import VerificationRecordSerializer
from verifications.services import verify_document

from . import services
from .models import Document, DocumentShare, Folder
from .pagination import ContractPagination
from .serializers import (
    DocumentDetailSerializer,
    DocumentListSerializer,
    DocumentShareSerializer,
    DocumentUpdateSerializer,
    DocumentUploadSerializer,
    DocumentVerifyFileSerializer,
    DocumentVerifySerializer,
    FolderSerializer,
)

User = get_user_model()

NOTIFICATION_MESSAGES = {
    "verified": "was verified and anchored on-chain.",
    "pending": "is waiting for reviewer approval.",
    "rejected": "failed verification. The hash does not match.",
    "not_found": "was checked and no matching record was found.",
}


# ---------------------------------------------------------------------------
# Access helpers
# ---------------------------------------------------------------------------

def can_read(document, user):
    """Owner, reviewer/admin or a shared user may read one document."""

    if getattr(user, "is_reviewer", False):
        return True
    if document.owner_id == user.pk:
        return True
    return document.shares.filter(shared_with=user).exists()


def can_edit(document, user):
    """Owner or a shared user with edit permission may change a document."""

    if document.owner_id == user.pk:
        return True
    return document.shares.filter(
        shared_with=user,
        permission=DocumentShare.Permission.EDIT,
    ).exists()


def owned_document_or_404(user, pk):
    """Fetch an owned document; other users get 404 so ids are not leaked."""

    return get_object_or_404(
        Document.objects.select_related("owner", "folder"),
        pk=pk,
        owner=user,
    )


def readable_document_or_404(user, pk):
    document = get_object_or_404(
        Document.objects.select_related("owner", "folder"),
        pk=pk,
    )
    if not can_read(document, user):
        raise PermissionDenied("You do not have access to this document.")
    return document


# ---------------------------------------------------------------------------
# Folders
# ---------------------------------------------------------------------------

class FolderListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        folders = Folder.objects.filter(owner=request.user).select_related("parent")
        parent = request.query_params.get("parent")
        if parent:
            if parent.lower() in {"root", "none", "null"}:
                folders = folders.filter(parent__isnull=True)
            else:
                folders = folders.filter(parent_id=parent)
        serializer = FolderSerializer(
            folders,
            many=True,
            context={"request": request},
        )
        return Response(serializer.data)

    def post(self, request):
        serializer = FolderSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        folder = serializer.save(owner=request.user)
        record_activity(
            request.user,
            "folder_created",
            folder.name,
            document=None,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class FolderDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        folder = get_object_or_404(Folder, pk=pk, owner=request.user)
        return Response(
            FolderSerializer(folder, context={"request": request}).data
        )

    def patch(self, request, pk):
        folder = get_object_or_404(Folder, pk=pk, owner=request.user)
        serializer = FolderSerializer(
            folder,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        record_activity(request.user, "folder_updated", folder.name)
        return Response(serializer.data)

    def delete(self, request, pk):
        folder = get_object_or_404(Folder, pk=pk, owner=request.user)

        if folder.children.exists():
            return Response(
                {"detail": "Delete or move the subfolders first."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if folder.documents.exists():
            return Response(
                {"detail": "Move or permanently delete the documents first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        record_activity(request.user, "folder_deleted", folder.name)
        folder.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------

class DocumentListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        """The signed-in user's documents, newest first.

        ``scope=owned`` (default), ``scope=shared`` or ``scope=all`` selects
        whose records are listed. ``trashed=true`` shows the trash.
        """

        scope = (request.query_params.get("scope") or "owned").lower()
        documents = Document.objects.select_related("owner", "folder")

        if scope == "shared":
            documents = documents.filter(shares__shared_with=request.user)
        elif scope == "all":
            documents = documents.filter(
                Q(owner=request.user) | Q(shares__shared_with=request.user)
            )
        else:
            documents = documents.filter(owner=request.user)

        trashed = (request.query_params.get("trashed") or "false").lower()
        if trashed in {"1", "true", "yes"}:
            documents = documents.filter(owner=request.user, is_trashed=True)
        else:
            documents = documents.filter(is_trashed=False)

        search = (request.query_params.get("search") or "").strip()
        if search:
            documents = documents.filter(
                Q(title__icontains=search)
                | Q(original_name__icontains=search)
                | Q(reference__icontains=search)
            )

        status_filter = (request.query_params.get("status") or "all").lower()
        if status_filter in dict(Document.Status.choices):
            documents = documents.filter(status=status_filter)

        folder = request.query_params.get("folder")
        if folder:
            if folder.lower() in {"root", "none", "null"}:
                documents = documents.filter(folder__isnull=True)
            else:
                documents = documents.filter(folder_id=folder)

        documents = documents.distinct()
        paginator = ContractPagination()
        page = paginator.paginate_queryset(documents, request, view=self)
        serializer = DocumentListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        """Multipart upload. The server hashes and stores the file itself."""

        serializer = DocumentUploadSerializer(
            data=request.data,
            context={"request": request},
        )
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


class DocumentDetailView(APIView):
    """Read, edit, trash or describe one document.

    The owner, reviewers, administrators and shared users may read it. Everyone
    else signed in receives 403; an unknown id receives 404.
    """

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request, pk):
        document = readable_document_or_404(request.user, pk)
        return Response(DocumentDetailSerializer(document).data)

    def patch(self, request, pk):
        document = get_object_or_404(
            Document.objects.select_related("owner", "folder"),
            pk=pk,
        )
        if not can_edit(document, request.user):
            raise PermissionDenied("You cannot edit this document.")

        serializer = DocumentUpdateSerializer(
            document,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)

        try:
            document = serializer.save()
        except IntegrityError:
            return Response(
                {"detail": "You already have a document with these exact bytes."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        record_activity(
            request.user,
            "updated",
            document.display_name,
            document=document,
        )
        log_request_event(
            request,
            "document.updated",
            target=document.display_name,
            reference=document.reference,
            description="Document metadata was changed.",
        )
        return Response(DocumentDetailSerializer(document).data)

    def delete(self, request, pk):
        """DELETE moves a document to the trash. Use purge to remove it."""

        document = owned_document_or_404(request.user, pk)
        if not document.is_trashed:
            document.is_trashed = True
            document.trashed_at = timezone.now()
            document.save(update_fields=["is_trashed", "trashed_at", "updated_at"])
            record_activity(
                request.user,
                "trashed",
                document.display_name,
                document=document,
            )
            log_request_event(
                request,
                "document.trashed",
                target=document.display_name,
                reference=document.reference,
                description="The document was moved to trash; its anchor is unchanged.",
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class DocumentStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        owned = Document.objects.filter(owner=request.user)
        active = owned.filter(is_trashed=False)
        counts = active.aggregate(
            total=Count("pk"),
            verified=Count("pk", filter=Q(status=Document.Status.VERIFIED)),
            pending=Count("pk", filter=Q(status=Document.Status.PENDING)),
            rejected=Count("pk", filter=Q(status=Document.Status.REJECTED)),
        )
        counts["shared"] = DocumentShare.objects.filter(
            shared_with=request.user,
            document__is_trashed=False,
        ).count()
        counts["documents"] = counts["total"]
        counts["folders"] = Folder.objects.filter(owner=request.user).count()
        counts["trash"] = owned.filter(is_trashed=True).count()
        counts["shared_with_me"] = counts["shared"]
        counts["shared_by_me"] = (
            DocumentShare.objects.filter(
                shared_by=request.user,
                document__is_trashed=False,
            )
            .values("document")
            .distinct()
            .count()
        )
        counts["storage_used"] = (
            active.aggregate(total=Sum("size"))["total"] or 0
        )
        return Response(counts)


class DocumentVerifyView(APIView):
    """Compare an uploaded file with the signed-in user's stored documents.

    This is the fixed frontend contract endpoint. The file is hashed and
    discarded. Verification never changes a document's review status: it only
    records what was found.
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
        method = (
            VerificationRecord.Method.REFERENCE
            if reference
            else VerificationRecord.Method.UPLOAD
        )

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
            submitted_name=document.display_name if document else submitted_name,
            submitted_hash=digest,
            file_type=document.file_type if document else file_type,
            method=method,
            source=VerificationRecord.Source.UPLOADED_FILE,
            expected_hash=document.sha256 if document else "",
            actual_hash=digest,
            file_name=submitted_name,
            result=result,
            notes=message,
        )

        if document is not None:
            Notification.objects.create(
                user=request.user,
                document=document,
                type=(
                    Notification.Type.REJECTED
                    if result == VerificationRecord.Result.NOT_FOUND
                    else result
                ),
                message=NOTIFICATION_MESSAGES.get(result, "was checked."),
            )

        record_activity(
            request.user,
            result,
            document.display_name if document else submitted_name,
            document=document,
        )
        if result in {
            VerificationRecord.Result.VERIFIED,
            VerificationRecord.Result.REJECTED,
            VerificationRecord.Result.NOT_FOUND,
        }:
            action = f"verification.{result}"
        else:
            action = "verification.checked"
        log_request_event(
            request,
            action,
            target=document.display_name if document else submitted_name,
            reference=document.reference if document else reference,
            description=message,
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


class DocumentVerifyByIdView(APIView):
    """Person B's per-document check: stored bytes or an uploaded copy."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk):
        document = readable_document_or_404(request.user, pk)
        serializer = DocumentVerifyFileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        record = verify_document(
            document,
            user=request.user,
            uploaded_file=serializer.validated_data.get("file"),
            note=serializer.validated_data.get("note", ""),
        )

        return Response(
            {
                "id": record.pk,
                "status": record.result,
                "name": record.submitted_name,
                "file_type": record.file_type,
                "reference": document.reference,
                "category": document.category,
                "fingerprint": record.actual_hash,
                "expected_hash": record.expected_hash,
                "actual_hash": record.actual_hash,
                "source": record.source,
                "owner": document.owner.display_name,
                "issuer": document.issuer,
                "checked_at": record.created_at.isoformat(),
                "message": record.notes,
                "detail_url": f"document-details.html?id={document.pk}",
            }
        )


class DocumentDownloadView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        document = readable_document_or_404(request.user, pk)

        if not document.file or not document.file.storage.exists(
            document.file.name
        ):
            return Response(
                {"detail": "The stored file could not be found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        record_activity(
            request.user,
            "downloaded",
            document.display_name,
            document=document,
        )
        log_request_event(
            request,
            "document.download",
            target=document.display_name,
            reference=document.reference,
            description="The original file was downloaded from storage.",
        )
        content_type = (
            document.mime_type
            or mimetypes.guess_type(document.original_name or document.file.name)[0]
            or "application/octet-stream"
        )
        return FileResponse(
            document.file.open("rb"),
            as_attachment=True,
            filename=document.original_name
            or document.file.name.split("/")[-1],
            content_type=content_type,
        )


class DocumentSharesView(APIView):
    """List or create access grants for one document (owner only)."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        document = owned_document_or_404(request.user, pk)
        shares = document.shares.select_related("shared_with", "shared_by")
        return Response(DocumentShareSerializer(shares, many=True).data)

    def post(self, request, pk):
        document = owned_document_or_404(request.user, pk)
        email = str(request.data.get("email", "")).strip().lower()
        permission = request.data.get(
            "permission",
            DocumentShare.Permission.VIEW,
        )

        if permission not in DocumentShare.Permission.values:
            raise ValidationError({"permission": "Use one of: view, edit."})
        if not email:
            raise ValidationError({"email": "Email is required."})

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if not user:
            raise ValidationError(
                {"email": "No active DocuChain account uses this email."}
            )
        if user.pk == document.owner_id:
            raise ValidationError(
                {"email": "The document owner already has access."}
            )

        share, created = DocumentShare.objects.update_or_create(
            document=document,
            shared_with=user,
            defaults={
                "shared_by": request.user,
                "permission": permission,
            },
        )

        if created:
            record_activity(
                request.user,
                "shared",
                document.display_name,
                document=document,
            )
            notify_user(
                user,
                type=Notification.Type.SHARED,
                message=(
                    f"{request.user.display_name} shared "
                    f'"{document.display_name}" with you.'
                ),
                document=document,
            )
            log_request_event(
                request,
                "document.shared",
                target=document.display_name,
                reference=document.reference,
                description=f"Shared with {user.display_name} ({permission}).",
            )

        return Response(
            DocumentShareSerializer(share).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class DocumentUnshareView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        document = owned_document_or_404(request.user, pk)
        share_id = request.data.get("share_id")
        email = str(request.data.get("email", "")).strip().lower()

        shares = document.shares.select_related("shared_with")
        if share_id:
            shares = shares.filter(pk=share_id)
        elif email:
            shares = shares.filter(shared_with__email__iexact=email)
        else:
            raise ValidationError({"detail": "Provide share_id or email."})

        share = shares.first()
        if not share:
            return Response(
                {"detail": "Share not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        record_activity(
            request.user,
            "share_removed",
            document.display_name,
            document=document,
        )
        log_request_event(
            request,
            "document.unshared",
            target=document.display_name,
            reference=document.reference,
            description="A user's access to the document was removed.",
        )
        share.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DocumentRestoreView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        document = owned_document_or_404(request.user, pk)
        if document.is_trashed:
            document.is_trashed = False
            document.trashed_at = None
            document.save(update_fields=["is_trashed", "trashed_at", "updated_at"])
            record_activity(
                request.user,
                "restored",
                document.display_name,
                document=document,
            )
            log_request_event(
                request,
                "document.restored",
                target=document.display_name,
                reference=document.reference,
                description="The document was restored from trash.",
            )
        return Response(DocumentDetailSerializer(document).data)


class DocumentPurgeView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        document = owned_document_or_404(request.user, pk)
        if not document.is_trashed:
            raise ValidationError(
                {
                    "detail": (
                        "Move the document to trash before deleting it "
                        "permanently."
                    )
                }
            )

        record_activity(
            request.user,
            "deleted",
            document.display_name,
        )
        log_request_event(
            request,
            "document.purged",
            target=document.display_name,
            reference=document.reference,
            description="The file was deleted permanently. Any anchor remains on chain.",
        )
        document.file.delete(save=False)
        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DocumentVerificationHistoryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        document = readable_document_or_404(request.user, pk)
        records = document.verification_records.select_related(
            "document",
            "document__owner",
            "verifier",
        )
        paginator = ContractPagination()
        page = paginator.paginate_queryset(records, request, view=self)
        serializer = VerificationRecordSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)
