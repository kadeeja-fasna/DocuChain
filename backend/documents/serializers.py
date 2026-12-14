"""JSON shapes for document endpoints (see Frontend/DASHBOARD-API.md)."""

from rest_framework import serializers

from .models import Document
from .services import status_message


class DocumentListSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    uploaded_at = serializers.SerializerMethodField()
    detail_url = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = (
            "id",
            "name",
            "file_type",
            "size",
            "status",
            "category",
            "reference",
            "uploaded_at",
            "detail_url",
        )

    def get_name(self, document):
        return document.display_name

    def get_uploaded_at(self, document):
        return document.created_at.date().isoformat() if document.created_at else ""

    def get_detail_url(self, document):
        return f"document-details.html?id={document.pk}"


class DocumentDetailSerializer(DocumentListSerializer):
    fingerprint = serializers.CharField(source="sha256", read_only=True)
    owner = serializers.CharField(source="owner.display_name", read_only=True)
    verified_at = serializers.SerializerMethodField()
    checked_at = serializers.SerializerMethodField()
    message = serializers.SerializerMethodField()

    class Meta(DocumentListSerializer.Meta):
        fields = DocumentListSerializer.Meta.fields + (
            "verified_at",
            "checked_at",
            "fingerprint",
            "owner",
            "issuer",
            "block_number",
            "network",
            "transaction_hash",
            "message",
        )

    def get_verified_at(self, document):
        return document.verified_at.date().isoformat() if document.verified_at else ""

    def get_checked_at(self, document):
        record = document.verification_records.order_by("-created_at").first()
        moment = record.created_at if record else document.updated_at
        return moment.isoformat() if moment else ""

    def get_message(self, document):
        return status_message(document.status)


class DocumentUploadSerializer(serializers.Serializer):
    file = serializers.FileField()
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    category = serializers.ChoiceField(choices=Document.Category.choices)
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True)
    description = serializers.CharField(
        max_length=500,
        required=False,
        allow_blank=True,
    )


class DocumentVerifySerializer(serializers.Serializer):
    file = serializers.FileField()
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True)
    # Accepted for compatibility; the server always recomputes the hash.
    fingerprint = serializers.CharField(
        max_length=128,
        required=False,
        allow_blank=True,
    )
