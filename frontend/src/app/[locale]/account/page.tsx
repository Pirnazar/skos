import { resolveLocale } from "@/i18n/server";
import { isMockMode } from "@/config/server-env";
import { AccountUnavailable, accountMetadata } from "@/components/account/account-unavailable";
import { AuthPage } from "@/components/account/auth-page";

export const generateMetadata = accountMetadata("overview", "/account");

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  if (isMockMode()) return <AccountUnavailable locale={locale} section="overview" />;
  return <AuthPage locale={locale} section="overview" />;
}
