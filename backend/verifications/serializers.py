"""JSON shape for verification history (see Frontend/DASHBOARD-API.md)."""

from rest_framework import serializers

from .models import VerificationRecord


class VerificationRecordSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    file_type = serializers.SerializerMethodField()
    reference = serializers.SerializerMethodField()
    category = serializers.SerializerMethodField()
    status = serializers.CharField(source="result", read_only=True)
    owner = serializers.SerializerMethodField()
    issuer = serializers.SerializerMethodField()
    fingerprint = serializers.SerializerMethodField()
    block_number = serializers.SerializerMethodField()
    network = serializers.SerializerMethodField()
    checked_at = serializers.DateTimeField(source="created_at", read_only=True)
    message = serializers.CharField(source="notes", read_only=True)
    detail_url = serializers.SerializerMethodField()

    class Meta:
        model = VerificationRecord
        fields = (
            "id",
            "name",
            "file_type",
            "reference",
            "category",
            "status",
            "owner",
            "issuer",
            "fingerprint",
            "block_number",
            "network",
            "checked_at",
            "message",
            "detail_url",
            "source",
            "expected_hash",
            "actual_hash",
            "document",
        )

    def get_name(self, record):
        return record.document.display_name if record.document else record.submitted_name

    def get_file_type(self, record):
        return record.document.file_type if record.document else record.file_type

    def get_reference(self, record):
        return record.document.reference if record.document else ""

    def get_category(self, record):
        return record.document.category if record.document else ""

    def get_owner(self, record):
        return record.document.owner.display_name if record.document else ""

    def get_issuer(self, record):
        return record.document.issuer if record.document else ""

    def get_fingerprint(self, record):
        if record.actual_hash:
            return record.actual_hash
        return record.document.sha256 if record.document else record.submitted_hash

    def get_block_number(self, record):
        return record.document.block_number if record.document else ""

    def get_network(self, record):
        return record.document.network if record.document else ""

    def get_detail_url(self, record):
        if record.document:
            return f"document-details.html?id={record.document.pk}"
        return ""
