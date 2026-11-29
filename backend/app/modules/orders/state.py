"""Order state machine. Any transition not listed here is rejected (409 invalid_transition)."""

from __future__ import annotations

from app.modules.orders.models import OrderStatus as S

TRANSITIONS: dict[S, frozenset[S]] = {
    S.pending_payment: frozenset({S.paid, S.cancelled}),
    S.pending_confirmation: frozenset({S.processing, S.cancelled}),
    S.paid: frozenset({S.processing, S.cancelled}),
    S.processing: frozenset({S.packed, S.cancelled}),
    S.packed: frozenset({S.shipped, S.processing, S.cancelled}),
    S.shipped: frozenset({S.delivered}),
    S.delivered: frozenset({S.completed, S.return_requested}),
    S.completed: frozenset({S.return_requested}),
    S.return_requested: frozenset({S.returned, S.completed}),
    S.returned: frozenset(),
    S.cancelled: frozenset(),
}

# Targets that only the system may set: "paid" only from a verified payment, returns only via the returns workflow.
SYSTEM_ONLY_TARGETS = frozenset({S.paid, S.return_requested, S.returned})

# Statuses in which a customer may cancel the order themselves.
CUSTOMER_CANCELLABLE = frozenset({S.pending_payment, S.pending_confirmation})

# Statuses after which goods have left the warehouse.
SHIPPED_OR_LATER = frozenset({S.shipped, S.delivered, S.completed, S.return_requested, S.returned})


def can_transition(current: str, target: str) -> bool:
    try:
        return S(target) in TRANSITIONS[S(current)]
    except ValueError:
        return False


def public_status(status: str) -> str:
    """Coarse status from the storefront contract: pending_confirmation | confirmed | cancelled | failed."""
    if status in (S.pending_payment, S.pending_confirmation):
        return "pending_confirmation"
    if status == S.cancelled:
        return "cancelled"
    return "confirmed"
