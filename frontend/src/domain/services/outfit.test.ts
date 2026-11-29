import { describe, expect, it } from "vitest";
import type { WardrobeItem, WardrobeRole } from "../models/wardrobe";
import {
  checkOutfitForCart,
  defaultColor,
  imageForColor,
  lookItemsFromOutfit,
  outfitFromLook,
  outfitSlots,
  placeInOutfit,
  removeFromOutfit,
  roleFor,
} from "./outfit";

function variant(id: string, colorId: string, sizeId: string, available: number, price: number | null = 250000) {
  return {
    id,
    sku: id,
    colorId,
    sizeId,
    price: price === null ? null : { amount: price, currency: "RUB" as const },
    compareAtPrice: null,
    inventory: { available, status: available > 0 ? ("in_stock" as const) : ("out_of_stock" as const) },
  };
}

function item(productId: string, role: WardrobeRole, overrides: Partial<WardrobeItem> = {}): WardrobeItem {
  return {
    productId,
    slug: productId,
    name: productId,
    category: { id: "c", slug: "c", name: "c" },
    role,
    colors: [
      { id: "black", name: "Чёрный", hex: "#000000" },
      { id: "white", name: "Белый", hex: "#FFFFFF" },
    ],
    sizes: [
      { id: "M", label: "M" },
      { id: "L", label: "L" },
    ],
    variants: [variant(`${productId}-bM`, "black", "M", 0), variant(`${productId}-wM`, "white", "M", 3), variant(`${productId}-wL`, "white", "L", 1, null)],
    images: [
      { url: "/a.jpg", thumbUrl: "/a.jpg", alt: "", width: 3, height: 4, isDemo: false, colorId: null },
      { url: "/w.jpg", thumbUrl: "/w.jpg", alt: "", width: 3, height: 4, isDemo: false, colorId: "white" },
    ],
    price: { amount: 250000, currency: "RUB" },
    tone: "#eee",
    isNew: false,
    tryOnAvailable: true,
    tryOnUnavailableReason: null,
    ...overrides,
  };
}

describe("outfit composition", () => {
  it("resolves roles by product type first, then by category", () => {
    const settings = { productTypeRoles: { suit: "sets" as const }, categoryRoles: { suits: "outerwear" as const, trousers: "bottoms" as const } };
    expect(roleFor(settings, "suit", "suits")).toBe("sets");
    expect(roleFor(settings, "unknown", "trousers")).toBe("bottoms");
    expect(roleFor(settings, null, "accessories")).toBeNull();
  });

  it("a set replaces top and bottom; a top or bottom replaces the set", () => {
    let outfit = placeInOutfit({}, { role: "tops", productId: "t", colorId: "white", variantId: null });
    outfit = placeInOutfit(outfit, { role: "bottoms", productId: "b", colorId: "white", variantId: null });
    outfit = placeInOutfit(outfit, { role: "outerwear", productId: "o", colorId: "white", variantId: null });
    outfit = placeInOutfit(outfit, { role: "sets", productId: "s", colorId: "white", variantId: null });
    expect(outfitSlots(outfit).map((s) => s.role)).toEqual(["outerwear", "sets"]);
    outfit = placeInOutfit(outfit, { role: "bottoms", productId: "b2", colorId: "white", variantId: null });
    expect(outfitSlots(outfit).map((s) => s.role)).toEqual(["outerwear", "bottoms"]);
    expect(outfitSlots(removeFromOutfit(outfit, "outerwear")).map((s) => s.role)).toEqual(["bottoms"]);
  });

  it("picks the colour-specific photo and an in-stock default colour", () => {
    const shirt = item("shirt", "tops");
    expect(imageForColor(shirt, "white")?.url).toBe("/w.jpg");
    expect(imageForColor(shirt, "black")?.url).toBe("/a.jpg");
    expect(defaultColor(shirt)).toBe("white"); // black M is sold out
    expect(defaultColor(shirt, "black")).toBe("black");
  });

  it("checks sizes and availability before adding the whole outfit to the cart", () => {
    const items = new Map([
      ["t", item("t", "tops")],
      ["b", item("b", "bottoms")],
    ]);
    let outfit = placeInOutfit({}, { role: "tops", productId: "t", colorId: "white", variantId: "t-wM" });
    outfit = placeInOutfit(outfit, { role: "bottoms", productId: "b", colorId: "white", variantId: null });
    expect(checkOutfitForCart(outfit, items).missingSize).toEqual(["bottoms"]);
    outfit = placeInOutfit(outfit, { role: "bottoms", productId: "b", colorId: "white", variantId: "b-wL" });
    expect(checkOutfitForCart(outfit, items).unavailable).toEqual(["bottoms"]); // no price for the market
    outfit = placeInOutfit(outfit, { role: "bottoms", productId: "b", colorId: "white", variantId: "b-wM" });
    const ok = checkOutfitForCart(outfit, items);
    expect(ok.lines.map((l) => l.variant.id)).toEqual(["t-wM", "b-wM"]);
    expect(ok.missingSize).toEqual([]);
  });

  it("saves only variant IDs and restores them, dropping variants that no longer exist", () => {
    const items = new Map([["t", item("t", "tops")]]);
    expect(lookItemsFromOutfit(placeInOutfit({}, { role: "tops", productId: "t", colorId: "white", variantId: null }))).toBeNull();
    const saved = lookItemsFromOutfit(placeInOutfit({}, { role: "tops", productId: "t", colorId: "white", variantId: "t-wM" }));
    expect(saved).toEqual([{ productId: "t", variantId: "t-wM", role: "tops" }]);
    const restored = outfitFromLook([...saved!, { productId: "t", variantId: "gone", role: "tops" }], items);
    expect(restored.tops).toEqual({ role: "tops", productId: "t", colorId: null, variantId: null });
    expect(outfitFromLook(saved!, items).tops?.colorId).toBe("white");
  });
});
