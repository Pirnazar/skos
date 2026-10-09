import type { z } from "zod";
import type { CartValidationResult } from "@/domain/models/cart";
import type { CheckoutPreview, PaymentMethod, ShippingMethod } from "@/domain/models/checkout";
import type { Order } from "@/domain/models/order";
import type { Customer, CustomerAddress, CustomerOrderSummary } from "@/domain/models/customer";
import type {
  CartValidationDto,
  OrderDto,
  checkoutPreviewDto,
  customerAddressDto,
  customerDto,
  customerOrderSummaryDto,
  paymentMethodDto,
  shippingMethodDto,
} from "../api/dto/schemas";
import { mapImage, mapMoney, mapMoneyOrNull } from "./catalog";

export function mapCartValidation(dto: CartValidationDto): CartValidationResult {
  return {
    lines: dto.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId,
      requestedQuantity: line.requestedQuantity,
      quantity: line.quantity,
      available: line.available,
      status: line.status,
      product: line.product
        ? {
            slug: line.product.slug,
            name: line.product.name,
            sku: line.product.sku,
            image: line.product.image ? mapImage(line.product.image) : null,
            tone: line.product.tone ?? "#E7E4DC",
            colorName: line.product.colorName,
            sizeLabel: line.product.sizeLabel,
          }
        : null,
      unitPrice: mapMoneyOrNull(line.unitPrice),
      lineTotal: mapMoneyOrNull(line.lineTotal),
      alternatives: line.alternatives.map((a) => ({ ...a })),
    })),
    subtotal: mapMoneyOrNull(dto.subtotal),
    itemCount: dto.itemCount,
    isCheckoutReady: dto.isCheckoutReady,
    validatedAt: dto.validatedAt,
  };
}

export function mapShippingMethod(dto: z.infer<typeof shippingMethodDto>): ShippingMethod {
  return { ...dto, price: mapMoneyOrNull(dto.price) };
}

export function mapPaymentMethod(dto: z.infer<typeof paymentMethodDto>): PaymentMethod {
  return { ...dto };
}

export function mapCheckoutPreview(dto: z.infer<typeof checkoutPreviewDto>): CheckoutPreview {
  return {
    cart: mapCartValidation(dto.cart),
    subtotal: mapMoneyOrNull(dto.subtotal),
    shipping: mapMoneyOrNull(dto.shipping),
    shippingIsFinal: dto.shippingIsFinal,
    total: mapMoneyOrNull(dto.total),
  };
}

export function mapOrder(dto: OrderDto): Order {
  return {
    id: dto.id,
    number: dto.number,
    status: dto.status,
    isDemo: dto.isDemo,
    market: dto.market,
    createdAt: dto.createdAt,
    items: dto.items.map((item) => ({
      ...item,
      unitPrice: mapMoney(item.unitPrice),
      lineTotal: mapMoney(item.lineTotal),
    })),
    subtotal: mapMoney(dto.subtotal),
    shipping: mapMoneyOrNull(dto.shipping),
    total: mapMoney(dto.total),
    shippingMethodTitle: dto.shippingMethodTitle,
    paymentMethodTitle: dto.paymentMethodTitle,
    recipient: { ...dto.recipient },
  };
}

export function mapCustomer(dto: z.infer<typeof customerDto>): Customer {
  return { ...dto };
}

export function mapCustomerAddress(dto: z.infer<typeof customerAddressDto>): CustomerAddress {
  return { ...dto };
}

export function mapCustomerOrderSummary(dto: z.infer<typeof customerOrderSummaryDto>): CustomerOrderSummary {
  return { ...dto, total: mapMoney(dto.total) };
}
