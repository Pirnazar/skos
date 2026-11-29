import { describe, expect, it } from "vitest";
import { MAX_LOCAL_LOOKS, parsePersistedLooks } from "./looks-store";
import { sniffImageType, targetSize, validatePhotoFile } from "./image";

describe("guest looks storage", () => {
  const look = {
    id: "local-1",
    name: "Офис",
    items: [{ productId: "p", variantId: "v", role: "tops" }],
    createdAt: "2026-10-24T00:00:00Z",
  };

  it("keeps valid looks and drops broken records instead of failing", () => {
    const parsed = parsePersistedLooks({
      looks: [look, { ...look, id: "x", items: [] }, { ...look, items: [{ productId: "p", variantId: "v", role: "hat" }] }, "junk"],
    });
    expect(parsed).toEqual([look]);
    expect(parsePersistedLooks(null)).toEqual([]);
    expect(parsePersistedLooks({ looks: "nope" })).toEqual([]);
  });

  it("stores IDs only and caps the number of looks", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...look, id: `local-${i}` }));
    expect(parsePersistedLooks({ looks: many })).toHaveLength(MAX_LOCAL_LOOKS);
    const withPrice = { ...look, price: { amount: 1, currency: "RUB" } };
    expect(parsePersistedLooks({ looks: [withPrice] })[0]).not.toHaveProperty("price");
  });
});

describe("photo validation on the device", () => {
  const jpegHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webpHead = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  const options = { acceptedTypes: ["image/jpeg", "image/png", "image/webp"], maxBytes: 1000 };

  it("detects the real format by signature", () => {
    expect(sniffImageType(jpegHead)).toBe("image/jpeg");
    expect(sniffImageType(pngHead)).toBe("image/png");
    expect(sniffImageType(webpHead)).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("GIF89a__________"))).toBeNull();
  });

  it("rejects unsupported types, oversize files and disguised content", async () => {
    await expect(validatePhotoFile(new Blob([jpegHead], { type: "image/gif" }), options)).rejects.toMatchObject({ code: "unsupported_media_type" });
    await expect(validatePhotoFile(new Blob([jpegHead, new Uint8Array(2000)], { type: "image/jpeg" }), options)).rejects.toMatchObject({
      code: "file_too_large",
    });
    await expect(validatePhotoFile(new Blob([new TextEncoder().encode("<svg>not an image</svg>")], { type: "image/jpeg" }), options)).rejects.toMatchObject({
      code: "unsupported_media_type",
    });
    await expect(validatePhotoFile(new Blob([pngHead], { type: "image/png" }), options)).resolves.toBe("image/png");
  });

  it("downscales only large photos and never changes the aspect ratio", () => {
    expect(targetSize(1200, 1800)).toEqual({ width: 1200, height: 1800 });
    const big = targetSize(3000, 4500);
    expect(big).toEqual({ width: 1365, height: 2048 });
    expect(big.width / big.height).toBeCloseTo(3000 / 4500, 2);
  });
});
