import time
from dataclasses import dataclass, field
from typing import Literal

CircuitState = Literal["closed", "open", "half_open"]


@dataclass
class ProviderCircuitBreaker:
    """Per-provider circuit breaker protecting upstream APIs from cascading retries."""

    provider_id: str
    failure_threshold: int = 3
    recovery_timeout_seconds: float = 60.0
    _state: CircuitState = "closed"
    _failure_count: int = 0
    _opened_at: float | None = None
    _last_error: str | None = field(default=None)

    @property
    def state(self) -> CircuitState:
        if (
            self._state == "open"
            and self._opened_at is not None
            and (time.monotonic() - self._opened_at) >= self.recovery_timeout_seconds
        ):
            self._state = "half_open"
        return self._state

    @property
    def last_error(self) -> str | None:
        return self._last_error

    @property
    def failure_count(self) -> int:
        return self._failure_count

    def allow_request(self) -> bool:
        current = self.state
        return current in ("closed", "half_open")

    def record_success(self) -> None:
        self._state = "closed"
        self._failure_count = 0
        self._opened_at = None
        self._last_error = None

    def record_failure(self, error_message: str) -> None:
        self._failure_count += 1
        self._last_error = error_message
        if self._state == "half_open" or self._failure_count >= self.failure_threshold:
            self._state = "open"
            self._opened_at = time.monotonic()

    def reset(self) -> None:
        self.record_success()
