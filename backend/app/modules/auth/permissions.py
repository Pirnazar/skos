"""RBAC catalog. Permissions are checked on the backend for every protected admin action.

Changing this file requires a migration that syncs the ``permissions``/``role_permissions`` tables
(tests/test_rbac.py verifies the DB matches this catalog).
"""

from __future__ import annotations

from enum import StrEnum


class P(StrEnum):
    dashboard_read = "dashboard.read"
    analytics_read = "analytics.read"
    catalog_read = "catalog.read"
    catalog_write = "catalog.write"
    catalog_publish = "catalog.publish"
    media_write = "media.write"
    inventory_read = "inventory.read"
    inventory_write = "inventory.write"
    orders_read = "orders.read"
    orders_write = "orders.write"
    orders_export = "orders.export"
    payments_read = "payments.read"
    refunds_create = "refunds.create"
    returns_read = "returns.read"
    returns_manage = "returns.manage"
    customers_read = "customers.read"
    customers_pii_read = "customers.pii_read"  # full contact data; every access is audited
    customers_manage = "customers.manage"  # block/unblock, data-subject requests
    promotions_read = "promotions.read"
    promotions_write = "promotions.write"
    content_read = "content.read"
    content_write = "content.write"
    shipping_manage = "shipping.manage"
    payment_settings_manage = "payment_settings.manage"
    settings_read = "settings.read"
    settings_write = "settings.write"
    staff_read = "staff.read"
    staff_manage = "staff.manage"
    audit_read = "audit.read"
    compliance_read = "compliance.read"
    compliance_manage = "compliance.manage"
    marking_manage = "marking.manage"


PERMISSION_DESCRIPTIONS: dict[P, str] = {
    P.dashboard_read: "Просмотр дашборда",
    P.analytics_read: "Просмотр аналитики продаж",
    P.catalog_read: "Просмотр каталога в админке",
    P.catalog_write: "Создание и изменение товаров, категорий, коллекций",
    P.catalog_publish: "Публикация и скрытие товаров",
    P.media_write: "Загрузка и удаление изображений",
    P.inventory_read: "Просмотр остатков",
    P.inventory_write: "Корректировка остатков",
    P.orders_read: "Просмотр заказов",
    P.orders_write: "Изменение статусов, доставки, комментарии",
    P.orders_export: "Экспорт заказов",
    P.payments_read: "Просмотр платежей",
    P.refunds_create: "Возврат денежных средств",
    P.returns_read: "Просмотр возвратов",
    P.returns_manage: "Обработка возвратов",
    P.customers_read: "Список покупателей (маскированные данные)",
    P.customers_pii_read: "Полные контактные данные покупателей",
    P.customers_manage: "Блокировка аккаунтов, запросы субъектов ПДн",
    P.promotions_read: "Просмотр промокодов",
    P.promotions_write: "Управление промокодами",
    P.content_read: "Просмотр контента",
    P.content_write: "Управление контентом сайта",
    P.shipping_manage: "Настройка способов доставки",
    P.payment_settings_manage: "Настройка способов оплаты",
    P.settings_read: "Просмотр настроек магазина",
    P.settings_write: "Изменение настроек магазина",
    P.staff_read: "Просмотр администраторов",
    P.staff_manage: "Управление администраторами и ролями",
    P.audit_read: "Просмотр журнала аудита",
    P.compliance_read: "Просмотр юридических настроек и согласий",
    P.compliance_manage: "Управление юридическим профилем, документами, хранением ПДн",
    P.marking_manage: "Коды маркировки «Честный знак»",
}

ALL = frozenset(P)

ROLES: dict[str, tuple[str, str, frozenset[P]]] = {
    "super_admin": ("Суперадминистратор", "Полный доступ, включая назначение администраторов", ALL),
    "admin": (
        "Администратор",
        "Управление магазином; не может назначать роли admin/super_admin",
        ALL,
    ),
    "catalog_manager": (
        "Контент-менеджер каталога",
        "Товары, категории, коллекции, медиа, контент",
        frozenset(
            {
                P.dashboard_read,
                P.catalog_read,
                P.catalog_write,
                P.catalog_publish,
                P.media_write,
                P.inventory_read,
                P.content_read,
                P.content_write,
                P.promotions_read,
            }
        ),
    ),
    "order_manager": (
        "Менеджер заказов",
        "Заказы, доставка, возвраты, клиенты",
        frozenset(
            {
                P.dashboard_read,
                P.analytics_read,
                P.catalog_read,
                P.inventory_read,
                P.orders_read,
                P.orders_write,
                P.orders_export,
                P.payments_read,
                P.refunds_create,
                P.returns_read,
                P.returns_manage,
                P.customers_read,
                P.customers_pii_read,
                P.promotions_read,
                P.marking_manage,
            }
        ),
    ),
    "warehouse_manager": (
        "Менеджер склада",
        "Остатки, сборка и отгрузка, маркировка",
        frozenset(
            {
                P.dashboard_read,
                P.catalog_read,
                P.inventory_read,
                P.inventory_write,
                P.orders_read,
                P.returns_read,
                P.marking_manage,
            }
        ),
    ),
    "support": (
        "Поддержка",
        "Просмотр заказов и клиентов, комментарии к заказам",
        frozenset(
            {
                P.dashboard_read,
                P.catalog_read,
                P.inventory_read,
                P.orders_read,
                P.returns_read,
                P.customers_read,
                P.customers_pii_read,
            }
        ),
    ),
}

# Roles that only a super_admin may grant or revoke.
PRIVILEGED_ROLES = frozenset({"super_admin", "admin"})
