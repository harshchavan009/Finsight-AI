from collections.abc import AsyncGenerator

import pytest

from app.db.session import engine


@pytest.fixture(autouse=True)
async def _dispose_async_engine_per_test() -> AsyncGenerator[None, None]:
    """Keep asyncpg connections scoped cleanly to each function event loop in pytest."""
    await engine.dispose()
    yield
    await engine.dispose()
