"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import type { Locale } from "@/i18n/config";
import { Button } from "@/components/ui/button";
import { Checkbox, FieldHint, Input, Label } from "@/components/ui/form-controls";

const TEXT = {
  ru: {
    email: "Email",
    password: "Пароль",
    passwordHint: "Не меньше 8 символов, буквы и цифры",
    firstName: "Имя",
    consent: "Я даю согласие на обработку персональных данных",
    consentLink: "Текст согласия",
    marketing: "Хочу получать новости и предложения SKOS",
    login: "Войти",
    register: "Зарегистрироваться",
    toRegister: "Нет аккаунта? Зарегистрироваться",
    toLogin: "Уже есть аккаунт? Войти",
    errors: {
      invalid_credentials: "Неверный email или пароль.",
      account_locked: "Слишком много попыток. Попробуйте позже.",
      account_blocked: "Аккаунт заблокирован. Свяжитесь с поддержкой.",
      email_taken: "Пользователь с таким email уже зарегистрирован.",
      validation_failed: "Проверьте поля формы. Пароль — не меньше 8 символов, буквы и цифры.",
      rate_limited: "Слишком много попыток. Подождите минуту.",
      not_implemented: "Личный кабинет недоступен в демо-режиме витрины.",
      generic: "Не удалось выполнить вход. Попробуйте ещё раз.",
    } as Record<string, string>,
  },
  tk: {
    email: "E-poçta",
    password: "Açar söz",
    passwordHint: "Azyndan 8 nyşan, harplar we sanlar",
    firstName: "Ady",
    consent: "Şahsy maglumatlarymy işläp taýýarlamaga razylyk berýärin",
    consentLink: "Razylygyň teksti",
    marketing: "SKOS-yň habarlaryny we tekliplerini almak isleýärin",
    login: "Girmek",
    register: "Hasaba durmak",
    toRegister: "Hasabyňyz ýokmy? Hasaba duruň",
    toLogin: "Hasabyňyz barmy? Giriň",
    errors: {
      invalid_credentials: "E-poçta ýa-da açar söz nädogry.",
      account_locked: "Synanyşyklar örän köp. Soňrak synanyşyň.",
      account_blocked: "Hasap petiklenen. Goldaw bilen habarlaşyň.",
      email_taken: "Bu e-poçta bilen ulanyjy eýýäm hasaba alnan.",
      validation_failed: "Forma meýdanlaryny barlaň. Açar söz — azyndan 8 nyşan, harplar we sanlar.",
      rate_limited: "Synanyşyklar örän köp. Bir minut garaşyň.",
      not_implemented: "Witrinanyň demo düzgüninde şahsy otag elýeterli däl.",
      generic: "Girip bolmady. Ýene synanyşyň.",
    } as Record<string, string>,
  },
} satisfies Record<Locale, unknown>;

/** Только относительный путь этого сайта — никаких открытых редиректов. */
function safeNext(value: string | null, fallback: string): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : fallback;
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { locale, href } = useI18n();
  const text = TEXT[locale];
  const router = useRouter();
  const queryClient = useQueryClient();
  const next = safeNext(useSearchParams().get("next"), href(ROUTES.account));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body =
      mode === "login"
        ? { email: form.get("email"), password: form.get("password") }
        : {
            email: form.get("email"),
            password: form.get("password"),
            firstName: form.get("firstName") ?? "",
            consentPersonalData: form.get("consent") === "on",
            consentMarketing: form.get("marketing") === "on",
            locale,
          };
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-SKOS-Request": "1" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const code: string = data?.error?.code ?? "generic";
        setError(text.errors[code] ?? text.errors.generic!);
        return;
      }
      await queryClient.invalidateQueries();
      router.replace(next);
      router.refresh();
    } catch {
      setError(text.errors.generic!);
    } finally {
      setBusy(false);
    }
  };

  const other = mode === "login" ? `${ROUTES.account}/register` : `${ROUTES.account}/login`;
  return (
    <form onSubmit={(event) => void submit(event)} className="flex w-full max-w-[440px] flex-col gap-4" noValidate={false}>
      {mode === "register" ? (
        <Label>
          {text.firstName}
          <Input name="firstName" autoComplete="given-name" maxLength={60} />
        </Label>
      ) : null}
      <Label>
        {text.email}
        <Input name="email" type="email" autoComplete="email" required maxLength={254} />
      </Label>
      <Label>
        {text.password}
        <Input
          name="password"
          type="password"
          required
          minLength={mode === "register" ? 8 : 1}
          maxLength={128}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          aria-describedby={mode === "register" ? "password-hint" : undefined}
        />
        {mode === "register" ? <FieldHint id="password-hint">{text.passwordHint}</FieldHint> : null}
      </Label>
      {mode === "register" ? (
        <>
          <label className="flex items-start gap-3 text-sm">
            <Checkbox name="consent" required />
            <span>
              {text.consent}.{" "}
              <Link href={href(ROUTES.personalDataConsent)} className="underline underline-offset-4" target="_blank">
                {text.consentLink}
              </Link>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <Checkbox name="marketing" />
            <span>{text.marketing}</span>
          </label>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-error">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy} data-testid="auth-submit">
        {mode === "login" ? text.login : text.register}
        <ArrowRight className="size-[18px]" aria-hidden />
      </Button>
      <Link href={`${href(other)}${next !== href(ROUTES.account) ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-sm underline underline-offset-4">
        {mode === "login" ? text.toRegister : text.toLogin}
      </Link>
    </form>
  );
}
