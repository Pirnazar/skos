"""Imports every model so that Alembic and relationship() string references see the full metadata."""

from app.db.base import Base
from app.modules.admin.models import AuditLog
from app.modules.cart.models import Cart, CartItem
from app.modules.catalog.models import (
    Category,
    Collection,
    Color,
    Material,
    Product,
    ProductCollection,
    ProductImage,
    ProductPrice,
    ProductType,
    ProductVariant,
    Size,
    SizeGuide,
    VariantPrice,
)
from app.modules.checkout.models import IdempotencyRecord
from app.modules.compliance.models import (
    CustomerConsent,
    DataSubjectRequest,
    LegalDocument,
    MarkingCode,
    MerchantLegalProfile,
)
from app.modules.content.models import Banner, ContentPage, FaqItem, HomeBlock, StoreSetting
from app.modules.inventory.models import Inventory, InventoryMovement, InventoryReservation, Warehouse
from app.modules.media.models import MediaFile
from app.modules.notifications.models import Notification
from app.modules.orders.models import Order, OrderItem, OrderNote, OrderStatusHistory
from app.modules.payments.models import FiscalReceipt, Payment, PaymentEvent, PaymentMethod, Refund
from app.modules.promotions.models import Promotion, PromotionCategory, PromotionProduct, PromotionRedemption
from app.modules.returns.models import Return, ReturnItem
from app.modules.shipping.models import Shipment, ShipmentTrackingEvent, ShippingMethod
from app.modules.users.models import (
    Address,
    CustomerProfile,
    Favorite,
    Permission,
    Role,
    RolePermission,
    User,
    UserActionToken,
    UserRole,
    UserSession,
)
from app.modules.wardrobe.models import TryOnAsset, TryOnConsent, TryOnJob, WardrobeLook, WardrobeLookItem

__all__ = [
    "Address",
    "AuditLog",
    "Banner",
    "Base",
    "Cart",
    "CartItem",
    "Category",
    "Collection",
    "Color",
    "ContentPage",
    "CustomerConsent",
    "CustomerProfile",
    "DataSubjectRequest",
    "FaqItem",
    "Favorite",
    "FiscalReceipt",
    "HomeBlock",
    "IdempotencyRecord",
    "Inventory",
    "InventoryMovement",
    "InventoryReservation",
    "LegalDocument",
    "MarkingCode",
    "Material",
    "MediaFile",
    "MerchantLegalProfile",
    "Notification",
    "Order",
    "OrderItem",
    "OrderNote",
    "OrderStatusHistory",
    "Payment",
    "PaymentEvent",
    "PaymentMethod",
    "Permission",
    "Product",
    "ProductCollection",
    "ProductImage",
    "ProductPrice",
    "ProductType",
    "ProductVariant",
    "Promotion",
    "PromotionCategory",
    "PromotionProduct",
    "PromotionRedemption",
    "Refund",
    "Return",
    "ReturnItem",
    "Role",
    "RolePermission",
    "Shipment",
    "ShipmentTrackingEvent",
    "ShippingMethod",
    "Size",
    "SizeGuide",
    "StoreSetting",
    "TryOnAsset",
    "TryOnConsent",
    "TryOnJob",
    "User",
    "UserActionToken",
    "UserRole",
    "UserSession",
    "VariantPrice",
    "WardrobeLook",
    "WardrobeLookItem",
    "Warehouse",
]
