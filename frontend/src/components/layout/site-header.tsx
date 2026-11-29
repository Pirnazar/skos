"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Menu, Search, Sparkles, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useI18n } from "@/i18n/client";
import { HEADER_CATEGORY_SLUGS, ROUTES } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { CartLink, FavoritesLink, LanguageSwitcher } from "./header-actions";
import { SearchDialog } from "./search-dialog";
import { MarketSelect } from "./market-select";

function useScrolled(threshold = 8): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}

export function SiteHeader() {
  const { t, href, locale } = useI18n();
  const pathname = usePathname();
  const scrolled = useScrolled();
  const [menuOpen, setMenuOpen] = useState(false);

  const links = [
    { label: t.nav.catalog, href: href(ROUTES.catalog), active: pathname === href(ROUTES.catalog) },
    { label: t.nav.new, href: href(ROUTES.newArrivals), active: false },
    ...HEADER_CATEGORY_SLUGS.map((slug, index) => ({
      label: t.nav.categoryLinks[slug],
      href: href(ROUTES.category(slug)),
      active: false,
      // The last category shortcut does not fit next to the search field below 1440 px; it stays in the catalog
      // and in the mobile menu.
      wideOnly: index === HEADER_CATEGORY_SLUGS.length - 1,
    })),
    {
      label: t.nav.virtualWardrobe,
      href: href(ROUTES.virtualWardrobe),
      active: pathname === href(ROUTES.virtualWardrobe),
      // Новая функция — последней в меню, слегка выделена цветом бренда и иконкой, без «кричащих» бейджей.
      highlight: true,
    },
  ];

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b border-line bg-bg transition-shadow duration-300",
        scrolled && "shadow-md",
      )}
    >
      {/* Desktop ≥1280 */}
      <div
        className={cn(
          "container-skos hidden grid-cols-12 items-center gap-x-6 transition-[height] duration-300 xl:grid",
          scrolled ? "h-[60px]" : "h-[76px]",
        )}
      >
        <Link href={href(ROUTES.home)} aria-label={`SKOS — ${t.nav.home}`} className="col-span-2 justify-self-start">
          <Logo placeholderLabel={t.common.logoPlaceholder} />
        </Link>
        <nav aria-label={t.nav.mainNav} className="col-span-6 flex items-center gap-6 2xl:gap-8">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.active ? "page" : undefined}
              className={cn(
                "border-b-2 py-1.5 text-sm font-medium whitespace-nowrap hover:border-ink",
                link.active ? "border-accent" : "border-transparent",
                "highlight" in link && "inline-flex items-center gap-1.5 font-semibold text-accent",
                "wideOnly" in link && link.wideOnly && "hidden min-[1440px]:inline",
              )}
            >
              {"highlight" in link ? <Sparkles className="size-3.5" aria-hidden /> : null}
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="col-span-4 flex items-center justify-end gap-1">
          <SearchDialog
            trigger={
              <button
                type="button"
                aria-label={t.a11y.openSearch}
                className="mr-2 flex h-10 w-40 items-center justify-between gap-3 border border-line px-3 text-[13px] text-grey hover:border-ink 2xl:w-52"
              >
                <span>{t.nav.search}</span>
                <Search className="size-[18px]" aria-hidden />
              </button>
            }
          />
          <FavoritesLink />
          <CartLink />
          <LanguageSwitcher className="ml-3" />
        </div>
      </div>

      {/* Mobile / tablet <1280 */}
      <div className="container-skos flex h-14 items-center gap-1 xl:hidden">
        <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Dialog.Trigger
            aria-label={menuOpen ? t.nav.closeMenu : t.a11y.openMenu}
            className="-ml-3 flex size-11 items-center justify-center"
            data-testid="mobile-menu-button"
          >
            {menuOpen ? <X className="size-[22px]" aria-hidden /> : <Menu className="size-[22px]" aria-hidden />}
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-x-0 top-14 bottom-0 z-[38] bg-ink/30 animate-fade" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-x-0 top-14 bottom-0 z-[39] flex flex-col overflow-y-auto border-t border-line bg-bg animate-drop"
            >
              <Dialog.Title className="sr-only">{t.nav.menu}</Dialog.Title>
              <nav aria-label={t.nav.mainNav} className="container-skos flex flex-col py-4">
                {links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMenuOpen(false)}
                    aria-current={link.active ? "page" : undefined}
                    className={cn(
                      "flex min-h-14 items-center justify-between border-b border-line text-[22px] font-medium tracking-tight",
                      "highlight" in link && "text-accent",
                    )}
                  >
                    {"highlight" in link ? (
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="size-5" aria-hidden />
                        {link.label}
                      </span>
                    ) : (
                      link.label
                    )}
                    <ArrowRight className="size-5" aria-hidden />
                  </Link>
                ))}
              </nav>
              <div className="container-skos flex flex-col gap-1 pb-6 text-[15px]">
                {[
                  { label: t.nav.favorites, path: ROUTES.favorites },
                  { label: t.nav.about, path: ROUTES.about },
                  { label: t.pages.delivery, path: ROUTES.delivery },
                  { label: t.pages.returns, path: ROUTES.returns },
                  { label: t.pages.contacts, path: ROUTES.contacts },
                  { label: t.nav.account, path: ROUTES.account },
                ].map((item) => (
                  <Link key={item.path} href={href(item.path)} onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center">
                    {item.label}
                  </Link>
                ))}
              </div>
              <div className="container-skos mt-auto flex flex-wrap items-center gap-4 border-t-2 border-divider py-5">
                <LanguageSwitcher />
                <MarketSelect key={locale} />
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Link href={href(ROUTES.home)} aria-label={`SKOS — ${t.nav.home}`} className="mr-auto">
          <Logo size="sm" placeholderLabel={t.common.logoPlaceholder} />
        </Link>
        <LanguageSwitcher className="mr-2 hidden md:flex" />
        <FavoritesLink />
        <SearchDialog
          trigger={
            <button type="button" aria-label={t.a11y.openSearch} className="flex size-11 items-center justify-center hover:text-accent">
              <Search className="size-5" aria-hidden />
            </button>
          }
        />
        <CartLink className="-mr-3" />
      </div>
    </header>
  );
}
