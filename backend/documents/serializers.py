"""JSON shapes for document, folder and sharing endpoints.

The outer shapes follow ``Frontend/DASHBOARD-API.md``. Folder and sharing
serializers are ported from Person B's ``core/serializers.py`` and adapted to
the group ``accounts.User`` model (``display_name`` instead of ``full_name``).
"""

from pathlib import Path

from rest_framework import serializers

from . import services
from .models import Document, DocumentShare, Folder


def format_file_size(value):
    """Return a human-readable file size such as ``2.4 MB``."""

    try:
        size = float(value or 0)
    except (TypeError, ValueError):
        return ""

    if size <= 0:
        return ""

    units = ("B", "KB", "MB", "GB", "TB")
    index = 0
    while size >= 1024 and index < len(units) - 1:
        size /= 1024.0
        index += 1

    if index == 0:
        return f"{int(size)} B"
    return f"{size:.1f} {units[index]}"


class FolderSerializer(serializers.ModelSerializer):
    document_count = serializers.SerializerMethodField()
    children_count = serializers.SerializerMethodField()
    parent_name = serializers.CharField(source="parent.name", read_only=True)
    parent = serializers.PrimaryKeyRelatedField(
        queryset=Folder.objects.all(),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Folder
        fields = (
            "id",
            "name",
            "parent",
            "parent_name",
            "document_count",
            "children_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def get_document_count(self, obj):
        return obj.documents.filter(is_trashed=False).count()

    def get_children_count(self, obj):
        return obj.children.count()

    def validate(self, attrs):
        request = self.context["request"]
        user = request.user
        name = attrs.get("name", getattr(self.instance, "name", "")).strip()
        parent = attrs.get("parent", getattr(self.instance, "parent", None))

        if not name:
            raise serializers.ValidationError(
                {"name": "Folder name cannot be empty."}
            )

        if parent and parent.owner_id != user.id:
            raise serializers.ValidationError(
                {"parent": "You can only use your own folders as a parent."}
            )

        if self.instance:
            if parent and parent.pk == self.instance.pk:
                raise serializers.ValidationError(
                    {"parent": "A folder cannot be its own parent."}
                )

            current = parent
            while current:
                if current.pk == self.instance.pk:
                    raise serializers.ValidationError(
                        {"parent": "This move would create a folder loop."}
                    )
                current = current.parent

        duplicate = Folder.objects.filter(
            owner=user,
            parent=parent,
            name__iexact=name,
        )
        if self.instance:
            duplicate = duplicate.exclude(pk=self.instance.pk)
        if duplicate.exists():
            raise serializers.ValidationError(
                {"name": "A folder with this name already exists here."}
            )

        attrs["name"] = name
        return attrs


class DocumentListSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    uploaded_at = serializers.SerializerMethodField()
    detail_url = serializers.SerializerMethodField()
    size_label = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = (
            "id",
            "name",
            "file_type",
            "size",
            "size_label",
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

    def get_size_label(self, document):
        return format_file_size(document.size)


class DocumentDetailSerializer(DocumentListSerializer):
    fingerprint = serializers.CharField(source="sha256", read_only=True)
    owner = serializers.CharField(source="owner.display_name", read_only=True)
    owner_id = serializers.IntegerField(source="owner.pk", read_only=True)
    folder_name = serializers.CharField(source="folder.name", read_only=True)
    extension = serializers.CharField(read_only=True)
    verified_at = serializers.SerializerMethodField()
    checked_at = serializers.SerializerMethodField()
    message = serializers.SerializerMethodField()

    class Meta(DocumentListSerializer.Meta):
        fields = DocumentListSerializer.Meta.fields + (
            "description",
            "folder",
            "folder_name",
            "extension",
            "version",
            "mime_type",
            "verified_at",
            "checked_at",
            "fingerprint",
            "owner",
            "owner_id",
            "issuer",
            "block_number",
            "network",
            "transaction_hash",
            "message",
            "is_trashed",
        )

    def get_verified_at(self, document):
        return document.verified_at.date().isoformat() if document.verified_at else ""

    def get_checked_at(self, document):
        record = document.verification_records.order_by("-created_at").first()
        moment = record.created_at if record else document.updated_at
        return moment.isoformat() if moment else ""

    def get_message(self, document):
        return services.status_message(document.status)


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
    folder = serializers.PrimaryKeyRelatedField(
        queryset=Folder.objects.all(),
        required=False,
        allow_null=True,
    )

    def validate(self, attrs):
        folder = attrs.get("folder")
        request = self.context.get("request")
        if folder and request and folder.owner_id != request.user.pk:
            raise serializers.ValidationError(
                {"folder": "You can only store documents in your own folders."}
            )
        return attrs


class DocumentUpdateSerializer(serializers.ModelSerializer):
    file = serializers.FileField(required=False)
    category = serializers.ChoiceField(
        choices=Document.Category.choices,
        required=False,
    )
    folder = serializers.PrimaryKeyRelatedField(
        queryset=Folder.objects.all(),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Document
        fields = (
            "title",
            "category",
            "reference",
            "description",
            "folder",
            "file",
        )

    def validate_file(self, value):
        try:
            services.validate_upload(value)
        except services.InvalidUpload as error:
            raise serializers.ValidationError(str(error))
        return value

    def validate(self, attrs):
        request = self.context["request"]
        folder = attrs.get("folder")
        title = attrs.get("title")

        if folder and folder.owner_id != request.user.pk:
            raise serializers.ValidationError(
                {"folder": "You can only store documents in your own folders."}
            )

        if (
            self.instance
            and self.instance.owner_id != request.user.pk
            and "folder" in attrs
            and attrs["folder"] != self.instance.folder
        ):
            raise serializers.ValidationError(
                {"folder": "Only the owner can move this document."}
            )

        if title is not None and not title.strip():
            raise serializers.ValidationError({"title": "Title cannot be blank."})

        return attrs

    def update(self, instance, validated_data):
        upload = validated_data.get("file")
        old_file = instance.file if instance.file else None

        if upload is not None:
            name = services.safe_name(upload)
            validated_data["original_name"] = name
            validated_data["file_type"] = services.ALLOWED_EXTENSIONS.get(
                Path(name).suffix.lower(),
                instance.file_type,
            )
            validated_data["mime_type"] = (
                getattr(upload, "content_type", None)
                or "application/octet-stream"
            )
            validated_data["size"] = upload.size
            validated_data["sha256"] = services.file_hash(upload)
            validated_data["version"] = instance.version + 1
            # New bytes must be reviewed again before they count as verified.
            validated_data["status"] = Document.Status.PENDING
            validated_data["verified_at"] = None

        document = super().update(instance, validated_data)

        if upload is not None and old_file and old_file.name != document.file.name:
            old_file.delete(save=False)

        return document


class DocumentVerifySerializer(serializers.Serializer):
    file = serializers.FileField()
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True)
    # Accepted for compatibility; the server always recomputes the hash.
    fingerprint = serializers.CharField(
        max_length=128,
        required=False,
        allow_blank=True,
    )


class DocumentVerifyFileSerializer(serializers.Serializer):
    """Optional comparison file for ``POST /api/documents/{id}/verify``."""

    file = serializers.FileField(required=False, allow_null=True)
    note = serializers.CharField(
        max_length=255,
        required=False,
        allow_blank=True,
        default="",
    )

    def validate_file(self, value):
        if value is None:
            return value
        try:
            services.validate_upload(value)
        except services.InvalidUpload as error:
            raise serializers.ValidationError(str(error))
        return value


class DocumentShareSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    shared_by_name = serializers.CharField(
        source="shared_by.display_name",
        read_only=True,
        default="",
    )

    class Meta:
        model = DocumentShare
        fields = (
            "id",
            "document",
            "user",
            "shared_by",
            "shared_by_name",
            "permission",
            "created_at",
        )
        read_only_fields = fields

    def get_user(self, share):
        user = share.shared_with
        return {
            "id": user.pk,
            "name": user.display_name,
            "email": user.email,
        }
