import { Suspense } from "react";
import { getI18n } from "@/i18n/server";
import type { Locale } from "@/i18n/config";
import { ROUTES } from "@/config/navigation";
import { Breadcrumbs } from "@/components/common/breadcrumbs";
import { AuthForm } from "./auth-form";
import { AccountSession } from "./account-session";

/** Вход, регистрация и обзор кабинета при подключённом backend (DATA_SOURCE=api). */
export function AuthPage({ locale, section }: { locale: Locale; section: "login" | "register" | "overview" }) {
  const { t, href } = getI18n(locale);
  const title = section === "overview" ? t.account.title : t.account[section];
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
      <div className="mt-6 flex max-w-[640px] flex-col items-start gap-6">
        <h1 className="text-[36px] leading-none font-medium tracking-[-0.04em] md:text-5xl">{title}</h1>
        <Suspense>{section === "overview" ? <AccountSession /> : <AuthForm mode={section} />}</Suspense>
      </div>
    </div>
  );
}
