import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Docker image (Dockerfile) sets NEXT_OUTPUT=standalone; `next dev` / `next start` locally are unaffected.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  images: {
    formats: ["image/avif", "image/webp"],
    qualities: [75, 85],
    // Local MinIO in Docker. Enable only for the local environment.
    dangerouslyAllowLocalIP: process.env.NEXT_IMAGE_ALLOW_LOCAL_IP === "true",
    // Изображения из будущего backend/CDN: добавьте хост в NEXT_PUBLIC_IMAGE_HOSTS (через запятую).
    remotePatterns: (process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean)
      .flatMap((hostname) => [
        { protocol: "https" as const, hostname },
        ...(["localhost", "127.0.0.1"].includes(hostname)
          ? [{ protocol: "http" as const, hostname }]
          : []),
      ]),
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
