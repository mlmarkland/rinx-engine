"""PR-22c origin rate limits — defense in depth behind Cloudflare edge rules."""
from __future__ import annotations

import threading
import time
from collections import defaultdict

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, list[float]] = defaultdict(list)

    def check(self, key: str, limit: int, period_sec: int) -> tuple[bool, int]:
        now = time.time()
        cutoff = now - period_sec
        with self._lock:
            bucket = [t for t in self._hits[key] if t > cutoff]
            if len(bucket) >= limit:
                retry_after = max(1, int(bucket[0] + period_sec - now))
                self._hits[key] = bucket
                return False, retry_after
            bucket.append(now)
            self._hits[key] = bucket
            return True, 0


def client_ip(request: Request) -> str:
    forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if forwarded:
        return forwarded
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class OriginRateLimitMiddleware(BaseHTTPMiddleware):
    STAFF_PREFIX = "/v1/staff/"
    STAFF_LIMIT = 30
    STAFF_PERIOD = 60
    CLUSTER_PATH = "/v1/cluster/run"
    CLUSTER_LIMIT = 10
    CLUSTER_PERIOD = 300
    SUPPORTER_PREFIX = "/v1/public/supporter/"
    SUPPORTER_LIMIT = 60
    SUPPORTER_PERIOD = 60
    SUPPORTER_VERIFY_PATH = "/v1/public/supporter/verify"
    SUPPORTER_VERIFY_LIMIT = 10
    SUPPORTER_VERIFY_PERIOD = 60

    def __init__(self, app) -> None:
        super().__init__(app)
        self._staff = SlidingWindowRateLimiter()
        self._cluster = SlidingWindowRateLimiter()
        self._supporter = SlidingWindowRateLimiter()
        self._supporter_verify = SlidingWindowRateLimiter()

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint):
        path = request.url.path
        ip = client_ip(request)

        if path.startswith(self.STAFF_PREFIX):
            ok, retry = self._staff.check(f"staff:{ip}", self.STAFF_LIMIT, self.STAFF_PERIOD)
            if not ok:
                return JSONResponse(
                    {"detail": "Rate limit exceeded. Try again shortly."},
                    status_code=429,
                    headers={"Retry-After": str(retry)},
                )

        if path == self.CLUSTER_PATH and request.method == "POST":
            ok, retry = self._cluster.check(f"cluster:{ip}", self.CLUSTER_LIMIT, self.CLUSTER_PERIOD)
            if not ok:
                return JSONResponse(
                    {"detail": "Rate limit exceeded. Try again shortly."},
                    status_code=429,
                    headers={"Retry-After": str(retry)},
                )

        if path.startswith(self.SUPPORTER_PREFIX):
            if path == self.SUPPORTER_VERIFY_PATH and request.method == "POST":
                ok, retry = self._supporter_verify.check(
                    f"supporter-verify:{ip}",
                    self.SUPPORTER_VERIFY_LIMIT,
                    self.SUPPORTER_VERIFY_PERIOD,
                )
            else:
                ok, retry = self._supporter.check(
                    f"supporter:{ip}",
                    self.SUPPORTER_LIMIT,
                    self.SUPPORTER_PERIOD,
                )
            if not ok:
                return JSONResponse(
                    {"detail": "Rate limit exceeded. Try again shortly."},
                    status_code=429,
                    headers={"Retry-After": str(retry)},
                )

        return await call_next(request)