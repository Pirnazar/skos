import { resolveLocale } from "@/i18n/server";
import { isMockMode } from "@/config/server-env";
import { AccountUnavailable, accountMetadata } from "@/components/account/account-unavailable";
import { AuthPage } from "@/components/account/auth-page";

export const generateMetadata = accountMetadata("login", "/account/login");

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  // Без backend форм входа нет: честное состояние «недоступно», а не нерабочая форма.
  if (isMockMode()) return <AccountUnavailable locale={locale} section="login" />;
  return <AuthPage locale={locale} section="login" />;
}
