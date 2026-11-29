import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const privatePaths = ["/cart", "/checkout", "/order", "/favorites", "/account"];
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin", ...["ru", "tk"].flatMap((l) => privatePaths.map((p) => `/${l}${p}`))],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
