"""JSON shapes for the blockchain explorer.

These match Frontend/DASHBOARD-API.md. The frontend normaliser also accepts
aliases, but the canonical names are used here.
"""

from rest_framework import serializers

from .models import Anchor, Block


class AnchorSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    owner = serializers.CharField(source="owner_name", read_only=True)
    block_height = serializers.IntegerField(source="block.height", read_only=True)

    class Meta:
        model = Anchor
        fields = (
            "id",
            "name",
            "owner",
            "category",
            "reference",
            "fingerprint",
            "tx_hash",
            "block_height",
            "anchored_at",
            "status",
        )

    def get_name(self, anchor):
        if anchor.document is not None:
            return anchor.document.display_name
        return anchor.name or anchor.reference or "Document"


class BlockSerializer(serializers.ModelSerializer):
    hash = serializers.CharField(source="block_hash", read_only=True)
    transactions = serializers.SerializerMethodField()
    anchors = AnchorSerializer(many=True, read_only=True)

    class Meta:
        model = Block
        fields = (
            "height",
            "hash",
            "timestamp",
            "transactions",
            "size",
            "proposer",
            "gas_used",
            "previous_hash",
            "anchors",
        )

    def get_transactions(self, block):
        return len(block.anchors.all())
