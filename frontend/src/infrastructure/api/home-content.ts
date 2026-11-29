import "server-only";
import { z } from "zod";
import { getServerEnv } from "@/config/server-env";
import type { RequestContext } from "@/domain/models/common";
import { imageDto, productSummaryDto, categoryDto } from "./dto/schemas";
import { createHttpClient } from "./http-client";

const bannerDto = z.object({
  id: z.string(),
  placement: z.string(),
  title: z.string(),
  subtitle: z.string().default(""),
  ctaLabel: z.string().nullable(),
  linkUrl: z.string().nullable(),
  image: imageDto.nullable(),
  mobileImage: imageDto.nullable(),
});
const blockDto = z.object({
  id: z.string(),
  type: z.enum([
    "hero",
    "categories",
    "product_carousel",
    "featured_collection",
    "promo",
    "about",
    "text",
  ]),
  title: z.string(),
  subtitle: z.string().default(""),
  image: imageDto.nullable(),
  settings: z.record(z.string(), z.unknown()),
  products: z.array(productSummaryDto).nullable(),
  categories: z.array(categoryDto).nullable(),
});
const homeDto = z.object({
  brand: z.object({ name: z.string(), slogan: z.string() }),
  hero: bannerDto.nullable(),
  banners: z.array(bannerDto),
  blocks: z.array(blockDto),
});
export type StorefrontHome = z.infer<typeof homeDto>;

/** API mode renders the same published blocks that the content editor saves. */
export async function getBackendHome(
  ctx: RequestContext,
): Promise<StorefrontHome | null> {
  const env = getServerEnv();
  if (env.DATA_SOURCE !== "api") return null;
  const client = createHttpClient({
    baseUrl: env.BACKEND_API_BASE_URL,
    timeoutMs: env.BACKEND_API_TIMEOUT_MS,
    defaultHeaders: env.BACKEND_API_KEY
      ? { "X-Storefront-Key": env.BACKEND_API_KEY }
      : undefined,
  });
  return client.request("storefront/home", {
    schema: homeDto,
    query: { locale: ctx.locale, market: ctx.market },
    headers: { "Accept-Language": ctx.locale, "X-Market": ctx.market },
    signal: ctx.signal,
    next: { revalidate: 60, tags: ["skos-content", "skos-catalog"] },
  });
}
