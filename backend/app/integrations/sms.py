"""SMS provider interface (phone OTP). No provider is connected — phone login stays disabled until one is
contracted (e.g. SMS.ru, SMSC, МТС Exolve) and its adapter is implemented here."""

from __future__ import annotations

from typing import Protocol


class SmsProvider(Protocol):
    code: str

    def is_configured(self) -> bool: ...

    async def send(self, phone: str, text: str) -> None: ...


class DisabledSmsProvider:
    code = "disabled"

    def is_configured(self) -> bool:
        return False

    async def send(self, phone: str, text: str) -> None:
        raise RuntimeError("SMS provider is not configured")


def get_sms_provider() -> SmsProvider:
    return DisabledSmsProvider()
