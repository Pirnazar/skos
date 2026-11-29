"use client";
/* eslint-disable @next/next/no-img-element -- Content preview uses media thumbnails supplied by the backend. */
import { useQuery } from "@tanstack/react-query";
import { ImageIcon } from "lucide-react";
import { adminApi, money } from "./client";
import type { Page, Price, Row } from "./types";
import { ErrorBox, useCan } from "./ui";

type PreviewBlock = {
  id: string;
  type: string;
  title: string;
  subtitle: string;
  imageId: string | null;
  isPublished: boolean;
  settings: Record<string, unknown>;
  ctaLabel?: string | null;
};
type Media = { id: string; url: string; thumbUrl: string; alt: string };
type Product = Row & {
  id: string;
  name: string;
  imageUrl: string | null;
  price: Price | null;
};

export function HomeBlockPreview({
  block,
  media,
  categories,
  collections,
  mobile,
  preloaded,
}: {
  block: PreviewBlock;
  media: Media[];
  categories: Row[];
  collections: Row[];
  mobile: boolean;
  preloaded?: Product[];
}) {
  const canCatalog = useCan("catalog.read");
  const source = String(block.settings.source ?? "popular");
  const params = new URLSearchParams({
    status: "published",
    page_size: String(
      Math.min(24, Math.max(1, Number(block.settings.limit) || 8)),
    ),
    sort: source === "new" ? "created" : "popularity",
  });
  if (source === "new") params.set("is_new", "true");
  if (source === "featured") params.set("is_featured", "true");
  if (source === "bestseller") params.set("is_bestseller", "true");
  for (const key of ["category", "collection"]) {
    const selected = (key === "category" ? categories : collections).find(
      (row) => row.slug === block.settings[key],
    );
    if (source === key && selected)
      params.set(`${key}_id`, String(selected.id));
  }
  const isProducts = ["product_carousel", "featured_collection"].includes(
    block.type,
  );
  const products = useQuery({
    queryKey: ["admin", "home-preview-products", params.toString()],
    enabled: canCatalog && isProducts && !preloaded,
    queryFn: () => adminApi<Page<Product>>(`products?${params}`),
  });
  const photo = media.find((item) => item.id === block.imageId);
  const cta = String(block.ctaLabel || block.settings.ctaLabel || "");
  const visibleCategories = categories.filter(
    (row) =>
      row.isPublished !== false &&
      (!Array.isArray(block.settings.slugs) ||
        !block.settings.slugs.length ||
        block.settings.slugs.includes(row.slug)),
  );
  return (
    <section
      className={`a-home-full-block a-home-full-${block.type} ${!block.isPublished ? "a-home-preview-hidden" : ""}`}
    >
      {!block.isPublished && (
        <span className="a-home-preview-hidden-label">
          Скрытый блок · предпросмотр
        </span>
      )}
      {photo && (
        <img className="a-home-full-cover" src={photo.url} alt={photo.alt} />
      )}
      <div className="a-home-full-copy">
        <h2>{block.title}</h2>
        <p>{block.subtitle}</p>
        {cta && <span className="a-home-preview-cta">{cta}</span>}
      </div>
      {(isProducts || block.type === "categories") && (
        <div
          className={`a-home-full-grid ${mobile ? "a-home-full-grid-mobile" : ""}`}
        >
          {isProducts
            ? (preloaded ?? products.data?.items ?? [])
                .slice(0, Number(block.settings.limit) || 8)
                .map((product) => (
                  <div key={product.id}>
                    {product.imageUrl ? (
                      <img src={product.imageUrl} alt="" />
                    ) : (
                      <span className="a-home-full-placeholder">
                        <ImageIcon size={24} />
                      </span>
                    )}
                    <strong>{product.name}</strong>
                    <small>{money(product.price)}</small>
                  </div>
                ))
            : visibleCategories.map((row) => {
                const image = media.find((file) => file.id === row.imageId);
                return (
                  <div key={String(row.id)}>
                    {image ? (
                      <img src={image.thumbUrl || image.url} alt={image.alt} />
                    ) : (
                      <span className="a-home-full-placeholder">
                        <ImageIcon size={24} />
                      </span>
                    )}
                    <strong>{String(row.name)}</strong>
                  </div>
                );
              })}
        </div>
      )}
      {isProducts && <ErrorBox error={products.error} />}
    </section>
  );
}
