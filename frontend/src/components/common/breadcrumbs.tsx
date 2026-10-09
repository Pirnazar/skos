import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { absoluteUrl, jsonLd } from "@/lib/seo";
import { cn } from "@/lib/utils";

export interface Crumb {
  readonly label: string;
  readonly href?: string;
}

/** Хлебные крошки + JSON-LD BreadcrumbList. Последний элемент — текущая страница. */
export function Breadcrumbs({ items, label, className, hideCurrentOnMobile = false }: { items: readonly Crumb[]; label: string; className?: string; hideCurrentOnMobile?: boolean }) {
  const structured = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      ...(item.href ? { item: absoluteUrl(item.href) } : {}),
    })),
  };
  return (
    <nav aria-label={label} className={cn("text-[13px] text-grey", className)}>
      <ol className="flex flex-wrap items-center gap-x-2">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className={cn("flex items-center gap-2", last && hideCurrentOnMobile && "hidden xl:flex")}>
              {item.href && !last ? (
                <Link href={item.href} className="inline-flex min-h-11 items-center hover:text-ink">
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page" className="inline-flex min-h-11 items-center text-ink">
                  {item.label}
                </span>
              )}
              {!last ? (
                <ChevronRight
                  className={cn("size-3.5", hideCurrentOnMobile && index === items.length - 2 && "hidden xl:block")}
                  aria-hidden
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
    </nav>
  );
}
