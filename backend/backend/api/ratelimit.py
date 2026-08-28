"""A small in-process token bucket for the public listeners.

Honest about what it is: per-process state, so on Lambda it limits per warm
container rather than globally. It exists to stop one loud client from filling
the event store, not as a DDoS defence — that job belongs to the API Gateway
stage throttle in infra/terraform, which is where the real limit lives.
"""

from __future__ import annotations

import threading
import time
from typing import Dict, Tuple


class RateLimiter:
    def __init__(self, capacity: int = 30, refill_per_s: float = 0.5, max_keys: int = 10000):
        self._capacity = capacity
        self._refill = refill_per_s
        self._max_keys = max_keys
        self._lock = threading.Lock()
        self._buckets: Dict[str, Tuple[float, float]] = {}

    def allow(self, key: str) -> bool:
        now = time.time()
        with self._lock:
            if len(self._buckets) > self._max_keys:
                self._buckets.clear()
            tokens, last = self._buckets.get(key, (float(self._capacity), now))
            tokens = min(self._capacity, tokens + (now - last) * self._refill)
            if tokens < 1.0:
                self._buckets[key] = (tokens, now)
                return False
            self._buckets[key] = (tokens - 1.0, now)
            return True
