"""RBAC roles/permissions, default warehouse, default store settings, seller profile placeholder

Revision ID: 0002_reference_data
Revises: 0001_initial
Create Date: 2026-10-09
"""

import json
import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_reference_data"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Literal snapshot of app/modules/auth/permissions.py at the time of this migration.
PERMISSIONS = {'dashboard.read': 'Просмотр дашборда',
 'analytics.read': 'Просмотр аналитики продаж',
 'catalog.read': 'Просмотр каталога в админке',
 'catalog.write': 'Создание и изменение товаров, категорий, коллекций',
 'catalog.publish': 'Публикация и скрытие товаров',
 'media.write': 'Загрузка и удаление изображений',
 'inventory.read': 'Просмотр остатков',
 'inventory.write': 'Корректировка остатков',
 'orders.read': 'Просмотр заказов',
 'orders.write': 'Изменение статусов, доставки, комментарии',
 'orders.export': 'Экспорт заказов',
 'payments.read': 'Просмотр платежей',
 'refunds.create': 'Возврат денежных средств',
 'returns.read': 'Просмотр возвратов',
 'returns.manage': 'Обработка возвратов',
 'customers.read': 'Список покупателей (маскированные данные)',
 'customers.pii_read': 'Полные контактные данные покупателей',
 'customers.manage': 'Блокировка аккаунтов, запросы субъектов ПДн',
 'promotions.read': 'Просмотр промокодов',
 'promotions.write': 'Управление промокодами',
 'content.read': 'Просмотр контента',
 'content.write': 'Управление контентом сайта',
 'shipping.manage': 'Настройка способов доставки',
 'payment_settings.manage': 'Настройка способов оплаты',
 'settings.read': 'Просмотр настроек магазина',
 'settings.write': 'Изменение настроек магазина',
 'staff.read': 'Просмотр администраторов',
 'staff.manage': 'Управление администраторами и ролями',
 'audit.read': 'Просмотр журнала аудита',
 'compliance.read': 'Просмотр юридических настроек и согласий',
 'compliance.manage': 'Управление юридическим профилем, документами, хранением ПДн',
 'marking.manage': 'Коды маркировки «Честный знак»'}

ROLES = {'super_admin': {'name': 'Суперадминистратор',
                 'description': 'Полный доступ, включая назначение администраторов',
                 'permissions': ['analytics.read',
                                 'audit.read',
                                 'catalog.publish',
                                 'catalog.read',
                                 'catalog.write',
                                 'compliance.manage',
                                 'compliance.read',
                                 'content.read',
                                 'content.write',
                                 'customers.manage',
                                 'customers.pii_read',
                                 'customers.read',
                                 'dashboard.read',
                                 'inventory.read',
                                 'inventory.write',
                                 'marking.manage',
                                 'media.write',
                                 'orders.export',
                                 'orders.read',
                                 'orders.write',
                                 'payment_settings.manage',
                                 'payments.read',
                                 'promotions.read',
                                 'promotions.write',
                                 'refunds.create',
                                 'returns.manage',
                                 'returns.read',
                                 'settings.read',
                                 'settings.write',
                                 'shipping.manage',
                                 'staff.manage',
                                 'staff.read']},
 'admin': {'name': 'Администратор',
           'description': 'Управление магазином; не может назначать роли admin/super_admin',
           'permissions': ['analytics.read',
                           'audit.read',
                           'catalog.publish',
                           'catalog.read',
                           'catalog.write',
                           'compliance.manage',
                           'compliance.read',
                           'content.read',
                           'content.write',
                           'customers.manage',
                           'customers.pii_read',
                           'customers.read',
                           'dashboard.read',
                           'inventory.read',
                           'inventory.write',
                           'marking.manage',
                           'media.write',
                           'orders.export',
                           'orders.read',
                           'orders.write',
                           'payment_settings.manage',
                           'payments.read',
                           'promotions.read',
                           'promotions.write',
                           'refunds.create',
                           'returns.manage',
                           'returns.read',
                           'settings.read',
                           'settings.write',
                           'shipping.manage',
                           'staff.manage',
                           'staff.read']},
 'catalog_manager': {'name': 'Контент-менеджер каталога',
                     'description': 'Товары, категории, коллекции, медиа, контент',
                     'permissions': ['catalog.publish',
                                     'catalog.read',
                                     'catalog.write',
                                     'content.read',
                                     'content.write',
                                     'dashboard.read',
                                     'inventory.read',
                                     'media.write',
                                     'promotions.read']},
 'order_manager': {'name': 'Менеджер заказов',
                   'description': 'Заказы, доставка, возвраты, клиенты',
                   'permissions': ['analytics.read',
                                   'catalog.read',
                                   'customers.pii_read',
                                   'customers.read',
                                   'dashboard.read',
                                   'inventory.read',
                                   'marking.manage',
                                   'orders.export',
                                   'orders.read',
                                   'orders.write',
                                   'payments.read',
                                   'promotions.read',
                                   'refunds.create',
                                   'returns.manage',
                                   'returns.read']},
 'warehouse_manager': {'name': 'Менеджер склада',
                       'description': 'Остатки, сборка и отгрузка, маркировка',
                       'permissions': ['catalog.read',
                                       'dashboard.read',
                                       'inventory.read',
                                       'inventory.write',
                                       'marking.manage',
                                       'orders.read',
                                       'returns.read']},
 'support': {'name': 'Поддержка',
             'description': 'Просмотр заказов и клиентов, комментарии к заказам',
             'permissions': ['catalog.read',
                             'customers.pii_read',
                             'customers.read',
                             'dashboard.read',
                             'inventory.read',
                             'orders.read',
                             'returns.read']}}

DEFAULT_SETTINGS = {
    "brand": (
        {
            "name": "SKOS",
            "slogan": "Хороший стиль должен быть доступен каждому",
            "translations": {"tk": {"slogan": "Gowy stil hemmeler üçin elýeterli bolmaly"}},
            "logoUrl": None,
            "logoInverseUrl": None,
        },
        True,
    ),
    "contacts": ({"phone": None, "email": None, "hours": None, "address": None}, True),
    "socials": ({"links": []}, True),
    "seo": (
        {
            "defaultTitle": "SKOS — мужская одежда",
            "titleTemplate": "%s | SKOS",
            "defaultDescription": "SKOS — современная мужская одежда. Хороший стиль должен быть доступен каждому.",
            "ogImageUrl": None,
        },
        True,
    ),
    "checkout": ({"guestCheckoutEnabled": True}, True),
    "returns_policy": (
        {
            "windowDays": 7,
            "requiresLegalReview": True,
            "note": "Срок и условия возврата требуют юридической проверки для выбранной модели продаж.",
        },
        True,
    ),
    "data_retention": (
        {
            "guestCartDays": 30,
            "customerCartDays": 180,
            "sessionDays": 30,
            "unpaidOrderPiiYears": 1,
            "orderPiiYears": 5,
            "auditLogYears": 3,
            "notificationDays": 180,
            "requiresLegalReview": True,
        },
        False,
    ),
}


def upgrade() -> None:
    conn = op.get_bind()
    perm_ids: dict[str, uuid.UUID] = {}
    for code, description in PERMISSIONS.items():
        perm_ids[code] = uuid.uuid4()
        conn.execute(
            sa.text("INSERT INTO permissions (id, code, description) VALUES (:id, :code, :d)"),
            {"id": perm_ids[code], "code": code, "d": description},
        )
    for code, role in ROLES.items():
        role_id = uuid.uuid4()
        conn.execute(
            sa.text("INSERT INTO roles (id, code, name, description, is_system) VALUES (:id, :code, :name, :d, true)"),
            {"id": role_id, "code": code, "name": role["name"], "d": role["description"]},
        )
        for perm in role["permissions"]:
            conn.execute(
                sa.text("INSERT INTO role_permissions (role_id, permission_id) VALUES (:r, :p)"),
                {"r": role_id, "p": perm_ids[perm]},
            )

    conn.execute(
        sa.text(
            "INSERT INTO warehouses (id, code, name, address, is_default, is_active) "
            "VALUES (:id, 'main', 'Основной склад', '', true, true)"
        ),
        {"id": uuid.uuid4()},
    )
    for key, (value, is_public) in DEFAULT_SETTINGS.items():
        conn.execute(
            sa.text("INSERT INTO store_settings (key, value, is_public) VALUES (:k, CAST(:v AS jsonb), :p)"),
            {"k": key, "v": json.dumps(value, ensure_ascii=False), "p": is_public},
        )
    # Seller of record is unknown until confirmed by the owner and a lawyer — no assumptions.
    conn.execute(
        sa.text(
            "INSERT INTO merchant_legal_profiles (id, entity_type, is_verified, is_active, notes) "
            "VALUES (:id, 'unknown', false, true, :notes)"
        ),
        {"id": uuid.uuid4(), "notes": "Заполните после подтверждения юридической схемы продаж (docs/legal-readiness.md)."},
    )


def downgrade() -> None:
    op.execute("DELETE FROM merchant_legal_profiles")
    op.execute("DELETE FROM store_settings")
    op.execute("DELETE FROM warehouses WHERE code = 'main'")
    op.execute("DELETE FROM user_roles")
    op.execute("DELETE FROM role_permissions")
    op.execute("DELETE FROM roles")
    op.execute("DELETE FROM permissions")
