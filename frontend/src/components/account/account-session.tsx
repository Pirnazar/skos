"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LogOut, Sparkles } from "lucide-react";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { fetchSession } from "@/features/virtual-wardrobe/api";
import { wardrobeText } from "@/features/virtual-wardrobe/i18n";

/** Минимальный обзор кабинета: кто вошёл, переход к сохранённым образам, выход. */
export function AccountSession() {
  const { t, f, href, locale } = useI18n();
  const text = wardrobeText(locale);
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: ["wardrobe", "session"], queryFn: fetchSession });
  if (session.isPending) return <Skeleton className="h-24 w-full max-w-md" />;
  if (!session.data?.authenticated) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href={href(`${ROUTES.account}/login`)}>
            {t.account.login}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href={href(`${ROUTES.account}/register`)}>{t.account.register}</Link>
        </Button>
      </div>
    );
  }
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST", headers: { "X-SKOS-Request": "1" }, credentials: "same-origin" });
    await queryClient.invalidateQueries();
  };
  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-[15px]" data-testid="account-email">
        {f(text.account.signedInAs, { email: session.data.customer?.email ?? "" })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href={href(ROUTES.virtualWardrobe)}>
            {text.looks.title}
            <Sparkles className="size-[18px]" aria-hidden />
          </Link>
        </Button>
        <Button variant="secondary" onClick={() => void logout()}>
          {text.account.signOut}
          <LogOut className="size-[18px]" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
