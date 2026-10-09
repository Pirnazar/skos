import Link from "next/link";
import type { Category } from "@/domain/models/catalog";
import type { ServerI18n } from "@/i18n/server";
import { CUSTOMER_LINKS, LEGAL_LINKS, ROUTES } from "@/config/navigation";
import { siteConfig } from "@/config/site";
import { Logo } from "./logo";
import { LanguageSwitcher } from "./header-actions";
import { MarketSelect } from "./market-select";

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-11 items-center text-sm leading-snug text-bg hover:underline hover:underline-offset-4 md:min-h-8">
      {children}
    </Link>
  );
}

export function SiteFooter({
  i18n,
  categories,
  showDemoNote,
}: {
  i18n: ServerI18n;
  categories: readonly Category[];
  showDemoNote: boolean;
}) {
  const { t, f, href } = i18n;
  const year = new Date().getFullYear();
  const groups = [
    {
      title: t.footer.catalog,
      items: [
        { label: t.common.allCatalog, href: href(ROUTES.catalog) },
        ...categories.map((c) => ({ label: c.name, href: href(ROUTES.category(c.slug)) })),
      ],
    },
    {
      title: t.footer.customers,
      items: [
        ...CUSTOMER_LINKS.map((key) => ({ label: t.pages[key], href: href(ROUTES[key]) })),
        { label: t.nav.favorites, href: href(ROUTES.favorites) },
        { label: t.nav.account, href: href(ROUTES.account) },
      ],
    },
    {
      title: t.footer.legal,
      items: [{ label: t.pages.about, href: href(ROUTES.about) }, ...LEGAL_LINKS.map((key) => ({ label: t.pages[key], href: href(ROUTES[key]) }))],
    },
  ];

  return (
    <footer className="bg-accent text-bg">
      <div className="container-skos pt-14 pb-6 md:pt-[72px]">
        <div className="grid gap-10 border-b-2 border-line-inverse pb-10 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_1fr_1fr] xl:gap-8">
          <div className="flex flex-col gap-4">
            <Logo inverse size="lg" placeholderLabel={t.common.logoPlaceholder} className="self-start" />
            <p className="max-w-[300px] text-[15px] leading-normal text-bg/85">{t.footer.slogan}</p>
          </div>
          {groups.map((group) => (
            <nav key={group.title} aria-label={group.title} className="flex flex-col gap-1">
              <span className="kicker mb-2 text-sand">{group.title}</span>
              {group.items.map((item) => (
                <FooterLink key={item.href} href={item.href}>
                  {item.label}
                </FooterLink>
              ))}
            </nav>
          ))}
          <div className="flex flex-col gap-3">
            <span className="kicker text-sand">{t.footer.social}</span>
            {siteConfig.social.length > 0 ? (
              <ul className="flex gap-2">
                {siteConfig.social.map((s) => (
                  <li key={s.id}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center border border-bg/40 px-3 text-sm hover:bg-bg hover:text-accent">
                      {s.id}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs leading-normal text-bg/75">{t.footer.socialNote}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 text-[13px] text-bg/80">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span>{f(t.footer.rights, { year })}</span>
            {showDemoNote ? (
              <span>
                {t.common.demoData} · {t.common.demoPhotos}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <MarketSelect inverse />
            <LanguageSwitcher inverse />
          </div>
        </div>
      </div>
    </footer>
  );
}
