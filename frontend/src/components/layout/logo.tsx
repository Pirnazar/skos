import Image from "next/image";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

/**
 * Логотип SKOS. Оригинальный файл логотипа в дизайн-ресурсах отсутствует, поэтому — как и в
 * утверждённых макетах — показывается явно помеченное пунктиром место под логотип.
 * После добавления файла укажите его в siteConfig.brand.logo — компонент переключится автоматически.
 */
export function Logo({
  inverse = false,
  size = "md",
  placeholderLabel,
  className,
}: {
  inverse?: boolean;
  size?: "sm" | "md" | "lg";
  placeholderLabel: string;
  className?: string;
}) {
  const asset = inverse ? (siteConfig.brand.logoInverse ?? siteConfig.brand.logo) : siteConfig.brand.logo;
  const height = size === "sm" ? 32 : size === "lg" ? 44 : 40;

  if (asset) {
    return (
      <Image
        src={asset.src}
        alt={siteConfig.name}
        width={Math.round((asset.width / asset.height) * height)}
        height={height}
        loading="eager"
        className={cn("h-auto w-auto", className)}
        style={{ height }}
      />
    );
  }

  return (
    <span
      data-logo-placeholder
      title={placeholderLabel}
      className={cn(
        "inline-flex items-center px-2.5 font-extrabold tracking-[0.2em] outline-1 outline-dashed",
        inverse ? "outline-bg/40" : "outline-line",
        size === "sm" && "h-[34px] text-[17px]",
        size === "md" && "h-10 text-[21px]",
        size === "lg" && "h-11 text-2xl",
        className,
      )}
    >
      {siteConfig.name}
      <span className="sr-only"> — {placeholderLabel}</span>
    </span>
  );
}
