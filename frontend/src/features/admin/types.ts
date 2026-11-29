export type Money = {
  amount: number;
  currency: string;
};
export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};
export type Admin = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
};
export type Price = {
  currency: string;
  amount: number;
  compareAtAmount?: number | null;
};
export type Variant = {
  id: string;
  sku: string;
  colorCode: string;
  colorName: string;
  sizeCode: string;
  sizeLabel: string;
  status: string;
  onHand: number;
  reserved: number;
  available: number;
  prices: Price[];
};
export type Product = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  status: string;
  categoryId: string;
  categoryName: string;
  description: string;
  shortDescription?: string;
  fit?: string | null;
  countryOfOrigin?: string | null;
  collectionIds?: string[];
  composition: string | null;
  care: string | null;
  materialCode: string | null;
  productTypeCode: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  isNew: boolean;
  isFeatured: boolean;
  isBestseller: boolean;
  totalAvailable: number;
  prices: Price[];
  variants: Variant[];
  images: {
    id: string;
    url: string;
    alt: string;
    isPrimary: boolean;
  }[];
  imageUrl?: string | null;
};
export type Stock = {
  inventoryId: string | null;
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  color: string;
  size: string;
  warehouseCode: string | null;
  onHand: number;
  reserved: number;
  available: number;
  isLow: boolean;
};
export type Order = {
  id: string;
  number: string;
  status: string;
  lifecycleStatus?: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  payment: {
    kind: string;
  };
  customerName?: string;
  total: Money;
  paidAmount: Money;
  refundedAmount: Money;
  createdAt: string;
  shippingMethodTitle: string;
  paymentMethodTitle: string;
  requiresAttention: boolean;
  attentionReason: string | null;
  allowedTransitions: string[];
  recipient: {
    name: string;
    phone: string;
    email: string;
    addressSummary: string;
  };
  items: {
    id: string;
    name: string;
    sku: string;
    quantity: number;
    lineTotal: Money;
    sizeLabel: string;
    colorName: string;
  }[];
  notes: {
    id: string;
    body: string;
    createdAt: string;
  }[];
  fullHistory: {
    kind: string;
    toStatus: string;
    comment: string;
    createdAt: string;
  }[];
  shipmentsAdmin: {
    trackingNumber: string | null;
    carrierName: string | null;
  }[];
  payments: {
    id: string;
    amount: number;
    currency: string;
    provider: string;
    status: string;
  }[];
};
export type Summary = {
  ordersCount: number;
  ordersToday: number;
  paidOrders: number;
  cancelledOrders: number;
  pendingProcessing: number;
  requiresAttention: number;
  revenue: Money[];
  averageOrderValue: Money[];
  lowStock: {
    total: number;
    items: {
      variantId: string;
      sku: string;
      productName: string;
      available: number;
    }[];
  };
  topProducts: {
    productId: string;
    name: string;
    sku: string;
    unitsSold: number;
    gross: Money;
  }[];
  definitions: Record<string, string>;
};
export type Sales = {
  points: {
    date: string;
    currency: string;
    orders: number;
    revenue: Money;
  }[];
};
export type Row = Record<string, unknown> & {
  id?: string;
};
