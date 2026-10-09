import { resolveLocale } from "@/i18n/server";
import { AccountUnavailable, accountMetadata } from "@/components/account/account-unavailable";

export const generateMetadata = accountMetadata("order", "/account/orders");

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  return <AccountUnavailable locale={resolveLocale(locale)} section="order" orderId={id.slice(0, 40)} />;
}
