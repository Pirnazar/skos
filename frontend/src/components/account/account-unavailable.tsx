import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Lock } from "lucide-react";
import { getI18n, resolveLocale } from "@/i18n/server";
import type { Locale } from "@/i18n/config";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { Breadcrumbs } from "@/components/common/breadcrumbs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AccountSection = "overview" | "login" | "register" | "profile" | "addresses" | "orders" | "order";

const SECTIONS: readonly { key: Exclude<AccountSection, "overview" | "order">; path: string }[] = [
  { key: "login", path: "/account/login" },
  { key: "register", path: "/account/register" },
  { key: "profile", path: "/account/profile" },
  { key: "addresses", path: "/account/addresses" },
  { key: "orders", path: "/account/orders" },
];

export function accountMetadata(section: AccountSection, path: string) {
  return async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
    const locale = resolveLocale((await params).locale);
    const { t } = getI18n(locale);
    const title = section === "overview" || section === "order" ? t.account.title : t.account[section];
    return pageMetadata({ locale, path, title, description: t.account.unavailableText, noIndex: true });
  };
}

/**
 * Будущий личный кабинет. Backend авторизации нет, поэтому здесь нет форм входа,
 * которые выглядели бы рабочими: только понятное состояние «Функция пока недоступна».
 * Контракты готовы: CustomerRepository (GET /me, /me/orders, /me/orders/{id}, /me/addresses).
 */
export function AccountUnavailable({ locale, section, orderId }: { locale: Locale; section: AccountSection; orderId?: string }) {
  const { t, f, href } = getI18n(locale);
  const title =
    section === "overview" ? t.account.title : section === "order" ? f(t.account.order, { id: orderId ?? "" }) : t.account[section];
  return (
    <div className="container-skos pt-3 pb-20 xl:pt-5 xl:pb-28">
      <Breadcrumbs
        label={t.nav.breadcrumbs}
        items={[
          { label: t.nav.home, href: href(ROUTES.home) },
          ...(section === "overview" ? [] : [{ label: t.account.title, href: href(ROUTES.account) }]),
          { label: title },
        ]}
      />
      <div className="mt-4 grid gap-10 xl:grid-cols-12 xl:gap-6">
        <nav aria-label={t.account.sections} className="flex flex-col border-t-2 border-divider xl:col-span-3">
          {SECTIONS.map((item) => (
            <Link
              key={item.key}
              href={href(item.path)}
              aria-current={section === item.key ? "page" : undefined}
              className={cn("flex min-h-12 items-center border-b border-line text-[15px]", section === item.key ? "font-semibold" : "text-grey hover:text-ink")}
            >
              {t.account[item.key]}
            </Link>
          ))}
        </nav>
        <div className="flex max-w-[640px] flex-col items-start gap-5 xl:col-span-7 xl:col-start-5">
          <h1 className="text-[36px] leading-none font-medium tracking-[-0.04em] md:text-5xl">{title}</h1>
          <div role="status" className="flex items-start gap-3 bg-tint p-5">
            <Lock className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div className="flex flex-col gap-1.5">
              <b className="text-[15px]">{t.account.unavailableTitle}</b>
              <p className="text-sm leading-relaxed text-grey">{t.account.unavailableText}</p>
            </div>
          </div>
          <Button asChild className="min-w-60">
            <Link href={href(ROUTES.catalog)}>
              {t.common.toCatalog}
              <ArrowRight className="size-[18px]" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
