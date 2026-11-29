"""Provider selection. One instance per process: polling must hit the instance that accepted the job (mock)."""

from __future__ import annotations

from app.core.config import get_settings
from app.modules.wardrobe.providers.base import (
    ProviderError,
    ProviderStatus,
    TryOnInput,
    VirtualTryOnProvider,
)
from app.modules.wardrobe.providers.fashn import FashnProvider
from app.modules.wardrobe.providers.mock import MockTryOnProvider

__all__ = [
    "FashnProvider",
    "MockTryOnProvider",
    "ProviderError",
    "ProviderStatus",
    "TryOnInput",
    "VirtualTryOnProvider",
    "get_provider",
    "set_provider_override",
]

_instances: dict[str, VirtualTryOnProvider] = {}
_override: VirtualTryOnProvider | None = None


class _DisabledMock(MockTryOnProvider):
    """Mock results must not reach real customers: outside development/test the mock reports unavailable."""

    def unavailable_reason(self) -> str | None:
        return "mock_provider_disabled"


def get_provider(name: str) -> VirtualTryOnProvider:
    if _override is not None:
        return _override
    if name not in _instances:
        if name == "fashn":
            _instances[name] = FashnProvider()
        elif get_settings().app_env in ("development", "test"):
            _instances[name] = MockTryOnProvider()
        else:
            _instances[name] = _DisabledMock()
    return _instances[name]


def set_provider_override(provider: VirtualTryOnProvider | None) -> None:
    """Tests only."""
    global _override
    _override = provider
    _instances.clear()
