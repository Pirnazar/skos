import { resolveLocale } from "@/i18n/server";
import { ContentPageView, contentPageMetadata } from "@/components/content/content-page";

export const generateMetadata = contentPageMetadata("contacts");

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <ContentPageView locale={resolveLocale((await params).locale)} pageKey="contacts" />;
}
