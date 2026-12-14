"""Read-only blockchain explorer endpoints.

The data comes from the persistent ``blockchain.Block`` / ``Anchor`` tables,
so the explorer shows the same chain the review decision wrote. Every route is
admin-only, matching Frontend/DASHBOARD-API.md.
"""

from django.db.models import Q
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from blockchain.models import (
    Anchor,
    Block,
    chain_id,
    consensus_name,
    network_name,
    validator_address,
)
from blockchain.serializers import AnchorSerializer, BlockSerializer
from blockchain.services import ensure_genesis
from common.permissions import IsAdmin
from common.ratelimit import client_ip, is_limited, record_attempt
from documents.pagination import ContractPagination

SEARCH_LIMIT = 60
SEARCH_WINDOW_SECONDS = 60


def _validator():
    return validator_address()


def _strip_0x(value):
    text = str(value or "").strip().lower()
    return text[2:] if text.startswith("0x") else text


def _avg_block_time():
    moments = list(Block.objects.order_by("height").values_list("timestamp", flat=True))
    if len(moments) < 2:
        return 0.0
    seconds = (moments[-1] - moments[0]).total_seconds()
    return round(seconds / (len(moments) - 1), 1)


class ExplorerStatsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        ensure_genesis()
        latest = Block.objects.order_by("-height").first()
        documents = (
            Anchor.objects.filter(status=Anchor.Status.ANCHORED)
            .values("document_id")
            .distinct()
            .count()
        )
        return Response(
            {
                "block_height": latest.height if latest else 0,
                "transactions": Anchor.objects.count(),
                "documents": documents,
                "avg_block_time": _avg_block_time(),
                "chain_id": chain_id(),
                "network": network_name(),
                "consensus": consensus_name(),
                "validator": "0x" + _validator(),
                "latest_block_at": (
                    latest.timestamp.isoformat() if latest else None
                ),
                "status": "operational",
            }
        )


class BlockListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        ensure_genesis()
        blocks = Block.objects.prefetch_related("anchors").order_by("-height")
        paginator = ContractPagination()
        page = paginator.paginate_queryset(blocks, request, view=self)
        return paginator.get_paginated_response(
            BlockSerializer(page, many=True).data
        )


class BlockDetailView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, height_or_hash):
        value = str(height_or_hash or "").strip()
        block = None

        if value.isdigit():
            block = (
                Block.objects.prefetch_related("anchors")
                .filter(height=int(value))
                .first()
            )
        else:
            bare = _strip_0x(value)
            block = (
                Block.objects.prefetch_related("anchors")
                .filter(
                    Q(block_hash__iexact=bare)
                    | Q(block_hash__iexact="0x" + bare)
                )
                .first()
            )

        if block is None:
            return Response(
                {"detail": "Block not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(BlockSerializer(block).data)


class AnchorListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        anchors = Anchor.objects.select_related("block", "document").order_by(
            "-anchored_at", "-pk"
        )

        search = (request.query_params.get("search") or "").strip()
        if search:
            anchors = anchors.filter(
                Q(name__icontains=search)
                | Q(owner_name__icontains=search)
                | Q(reference__icontains=search)
                | Q(fingerprint__icontains=search)
                | Q(document__title__icontains=search)
            )

        paginator = ContractPagination()
        page = paginator.paginate_queryset(anchors, request, view=self)
        return paginator.get_paginated_response(
            AnchorSerializer(page, many=True).data
        )


class ExplorerSearchView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        query = (request.query_params.get("q") or "").strip()
        if not query:
            return Response(
                {"detail": "Send ?q= with a block, hash, reference or address."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        key = f"explorer:search:{client_ip(request)}"
        if is_limited(key, SEARCH_LIMIT):
            return Response(
                {"detail": "Too many searches. Try again in a minute."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        record_attempt(key, SEARCH_WINDOW_SECONDS)

        ensure_genesis()
        lower = query.lower()
        bare = _strip_0x(lower)

        # A block height.
        if query.isdigit():
            block = (
                Block.objects.prefetch_related("anchors")
                .filter(height=int(query))
                .first()
            )
            if block is not None:
                return Response(
                    {"type": "block", "block": BlockSerializer(block).data}
                )

        # A 64-character block hash, transaction hash or fingerprint.
        if len(bare) == 64 and all(char in "0123456789abcdef" for char in bare):
            block = (
                Block.objects.prefetch_related("anchors")
                .filter(
                    Q(block_hash__iexact=bare)
                    | Q(block_hash__iexact="0x" + bare)
                )
                .first()
            )
            if block is not None:
                return Response(
                    {"type": "block", "block": BlockSerializer(block).data}
                )

            anchor = (
                Anchor.objects.select_related("block", "document")
                .filter(Q(tx_hash__iexact=bare) | Q(tx_hash__iexact="0x" + bare))
                .first()
            )
            if anchor is not None:
                return Response(
                    {
                        "type": "transaction",
                        "transaction": self._transaction(anchor),
                    }
                )

            anchor = (
                Anchor.objects.select_related("block", "document")
                .filter(fingerprint__iexact=bare)
                .first()
            )
            if anchor is not None:
                return Response(
                    {
                        "type": "document",
                        "document": AnchorSerializer(anchor).data,
                    }
                )

        # The demo validator wallet.
        if len(bare) == 40 and all(char in "0123456789abcdef" for char in bare):
            if bare == _validator():
                return Response(
                    {"type": "address", "address": self._address()}
                )

        # A document reference, name or owner. Require two characters so a
        # single letter cannot enumerate the whole chain.
        if len(query) >= 2:
            anchor = (
                Anchor.objects.select_related("block", "document")
                .filter(
                    Q(reference__iexact=query)
                    | Q(name__icontains=query)
                    | Q(owner_name__icontains=query)
                    | Q(document__title__icontains=query)
                )
                .order_by("-anchored_at")
                .first()
            )
            if anchor is not None:
                return Response(
                    {
                        "type": "document",
                        "document": AnchorSerializer(anchor).data,
                    }
                )

        return Response(
            {"detail": "No block, transaction or document matched."},
            status=status.HTTP_404_NOT_FOUND,
        )

    def _transaction(self, anchor):
        return {
            "hash": anchor.tx_hash,
            "block_height": anchor.block.height,
            "timestamp": anchor.anchored_at.isoformat(),
            "status": "confirmed",
            "from": "0x" + _validator(),
            "to": "0x" + anchor.fingerprint[:40],
            "method": "anchorDocument(bytes32,string)",
            "document": AnchorSerializer(anchor).data,
        }

    def _address(self):
        first = Block.objects.order_by("height").first()
        return {
            "address": "0x" + _validator(),
            "balance": "0.00 DOC",
            "transactions": Anchor.objects.count(),
            "documents": (
                Anchor.objects.filter(status=Anchor.Status.ANCHORED)
                .values("document_id")
                .distinct()
                .count()
            ),
            "first_seen": first.timestamp.date().isoformat() if first else None,
            "role": "Validator",
        }
