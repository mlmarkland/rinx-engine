import unittest
from unittest.mock import AsyncMock, MagicMock

from rate_limit import OriginRateLimitMiddleware, SlidingWindowRateLimiter


class SlidingWindowRateLimiterTests(unittest.TestCase):
    def test_allows_under_limit(self):
        rl = SlidingWindowRateLimiter()
        for _ in range(3):
            ok, _ = rl.check("k", 3, 60)
            self.assertTrue(ok)

    def test_blocks_at_limit(self):
        rl = SlidingWindowRateLimiter()
        for _ in range(2):
            ok, _ = rl.check("k", 2, 60)
            self.assertTrue(ok)
        ok, retry = rl.check("k", 2, 60)
        self.assertFalse(ok)
        self.assertGreaterEqual(retry, 1)


class OriginRateLimitMiddlewareTests(unittest.IsolatedAsyncioTestCase):
    async def test_staff_path_returns_429(self):
        mw = OriginRateLimitMiddleware(app=MagicMock())
        request = MagicMock()
        request.url.path = "/v1/staff/health"
        request.method = "GET"
        request.headers = {"x-forwarded-for": "203.0.113.9"}
        request.client = None
        call_next = AsyncMock(return_value=MagicMock(status_code=200))

        for _ in range(OriginRateLimitMiddleware.STAFF_LIMIT):
            res = await mw.dispatch(request, call_next)
            self.assertEqual(res.status_code, 200)

        res = await mw.dispatch(request, call_next)
        self.assertEqual(res.status_code, 429)
        self.assertEqual(call_next.await_count, OriginRateLimitMiddleware.STAFF_LIMIT)


if __name__ == "__main__":
    unittest.main()