"""Shared helpers that every app may import. Owner: Accounts & Auth."""

from django.core.cache import cache

# In development the cache is per-process memory, so the counter resets when
# the server restarts. With Redis (or another shared cache) later, the same
# code limits all workers without changes.


def attempt_count(key):
    return cache.get(key, 0)


def is_limited(key, limit):
    """True when `limit` failed attempts were already recorded."""
    return attempt_count(key) >= limit


def record_attempt(key, seconds):
    """Count one failed attempt and let the counter expire on its own."""
    count = attempt_count(key) + 1
    cache.set(key, count, seconds)
    return count


def clear_attempts(key):
    cache.delete(key)


def client_ip(request):
    """Best-effort client address for rate-limit keys."""
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "") or "unknown"
