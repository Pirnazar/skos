import { resolveLocale } from "@/i18n/server";
import { AccountUnavailable, accountMetadata } from "@/components/account/account-unavailable";

export const generateMetadata = accountMetadata("profile", "/account/profile");

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <AccountUnavailable locale={resolveLocale((await params).locale)} section="profile" />;
}
