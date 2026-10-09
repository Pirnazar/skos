"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch, type FieldPath, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowRight, ShoppingBag, Store } from "lucide-react";
import { toast } from "sonner";
import type { PaymentMethod, ShippingMethod } from "@/domain/models/checkout";
import { isMarketCode } from "@/domain/models/common";
import { formatMoney } from "@/domain/models/money";
import { useI18n } from "@/i18n/client";
import { useMarket } from "@/features/market/market-context";
import { createCheckoutSchema, emptyCheckoutValues, toCheckoutDraft, type CheckoutErrorCode, type CheckoutFormValues } from "@/features/checkout/schema";
import { DataSourceError, storefrontApi } from "@/lib/api-client";
import { useCartStore } from "@/stores/cart-store";
import { ROUTES } from "@/config/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox, FieldError, FieldHint, Input, Label, NativeSelect, Textarea } from "@/components/ui/form-controls";
import { Notice, Skeleton } from "@/components/ui/misc";
import { ProductImage } from "@/components/product/product-image";
import { cn } from "@/lib/utils";

function Section({ index, title, children }: { index: string; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-[18px]" aria-labelledby={`co-${index}`}>
      <div className="flex items-baseline gap-3.5 border-b-2 border-divider pb-3">
        <span className="text-[13px] font-bold text-accent">{index}</span>
        <h2 id={`co-${index}`} className="text-xl font-semibold tracking-tight md:text-[22px]">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function OptionCard({
  name,
  value,
  checked,
  disabled,
  title,
  description,
  aside,
  register,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  title: string;
  description: string;
  aside?: React.ReactNode;
  register: UseFormRegisterReturn;
}) {
  return (
    <label
      className={cn(
        "grid min-w-0 grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-3.5 border bg-surface px-[18px] py-4 text-left transition-colors",
        checked ? "border-ink" : "border-line",
        disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:border-ink",
      )}
    >
      <input type="radio" value={value} disabled={disabled} {...register} name={name} className="mt-0.5 size-[18px] accent-accent" />
      <span className="flex flex-col gap-1">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs leading-snug text-grey">{description}</span>
      </span>
      {aside ? <span className="max-w-32 text-right text-[13px] font-semibold">{aside}</span> : null}
    </label>
  );
}

const DEMO_VALUES: Partial<CheckoutFormValues> = {
  firstName: "Мерген",
  lastName: "Атаев",
  email: "mergen@example.com",
  city: "Ашхабад",
  addressLine: "ул. Примерная, 10, кв. 5",
};

export function CheckoutForm({
  shippingMethods,
  paymentMethods,
  isDemo,
}: {
  shippingMethods: readonly ShippingMethod[];
  paymentMethods: readonly PaymentMethod[];
  isDemo: boolean;
}) {
  const { t, f, p, href, locale } = useI18n();
  const { market, enabled, setMarket, isSwitching } = useMarket();
  const router = useRouter();
  const queryClient = useQueryClient();
  const hydrated = useCartStore((s) => s.hydrated);
  const items = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clear);
  const lines = useMemo(() => items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), [items]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const requiresAddress = useMemo(() => {
    const map = new Map(shippingMethods.map((m) => [m.id, m.requiresAddress]));
    return (id: string) => map.get(id) ?? true;
  }, [shippingMethods]);
  const schema = useMemo(() => createCheckoutSchema({ market, requiresAddress }), [market, requiresAddress]);

  const form = useForm<CheckoutFormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      ...emptyCheckoutValues(market),
      shippingMethodId: shippingMethods.find((m) => m.isAvailable)?.id ?? "",
      paymentMethodId: paymentMethods.find((m) => m.isAvailable)?.id ?? "",
    },
  });
  const { register, handleSubmit, control, setValue, setError, formState } = form;
  const [shippingMethodId, paymentMethodId, region] = useWatch({ control, name: ["shippingMethodId", "paymentMethodId", "region"] });
  const shipping = shippingMethods.find((m) => m.id === shippingMethodId);
  const needsAddress = shipping ? shipping.requiresAddress : true;

  // Смена страны продаж: новые способы доставки/оплаты, регион сбрасывается.
  useEffect(() => {
    setValue("country", market.code);
    setValue("region", "");
    const firstShipping = shippingMethods.find((m) => m.isAvailable)?.id ?? "";
    const firstPayment = paymentMethods.find((m) => m.isAvailable)?.id ?? "";
    if (!shippingMethods.some((m) => m.id === form.getValues("shippingMethodId") && m.isAvailable)) setValue("shippingMethodId", firstShipping);
    if (!paymentMethods.some((m) => m.id === form.getValues("paymentMethodId") && m.isAvailable)) setValue("paymentMethodId", firstPayment);
  }, [market.code, shippingMethods, paymentMethods, setValue, form]);

  const preview = useQuery({
    queryKey: ["checkout-preview", locale, market.code, lines, shippingMethodId, region],
    queryFn: ({ signal }) => storefrontApi.previewCheckout({ lines, shippingMethodId: shippingMethodId || null, region: region || null }, locale, signal),
    enabled: hydrated && lines.length > 0,
    placeholderData: keepPreviousData,
  });

  const submit = useMutation({
    mutationFn: (values: CheckoutFormValues) =>
      storefrontApi.submitOrder({ draft: toCheckoutDraft(values, lines, market, requiresAddress(values.shippingMethodId)), idempotencyKey }, locale),
    onSuccess: (order) => {
      setSubmitted(true);
      clearCart();
      setIdempotencyKey(crypto.randomUUID());
      router.push(href(ROUTES.orderSuccess(order.id)));
    },
    onError: (error) => {
      if (error instanceof DataSourceError && error.kind === "validation" && Object.keys(error.fieldErrors).length > 0) {
        for (const [field, codes] of Object.entries(error.fieldErrors)) {
          const name = field as FieldPath<CheckoutFormValues>;
          if (name in form.getValues()) setError(name, { type: "server", message: codes[0] ?? "required" }, { shouldFocus: true });
        }
        setSubmitError(null);
        return;
      }
      if (error instanceof DataSourceError && error.kind === "conflict") {
        setSubmitError(t.checkout.stockChanged);
        void queryClient.invalidateQueries({ queryKey: ["checkout-preview"] });
        void queryClient.invalidateQueries({ queryKey: ["cart-validation"] });
        return;
      }
      if (error instanceof DataSourceError && error.kind === "rate_limited") {
        setSubmitError(t.checkout.rateLimited);
        return;
      }
      setSubmitError(t.checkout.submitError);
      toast.error(t.checkout.submitError);
    },
  });

  const message = (code: string | undefined) => {
    if (!code) return undefined;
    const errors = t.checkout.errors as Record<CheckoutErrorCode, string>;
    const template = errors[code as CheckoutErrorCode] ?? t.checkout.errors.required;
    return f(template, { mask: market.phone.placeholder });
  };
  const fieldProps = (name: FieldPath<CheckoutFormValues>) => {
    const error = formState.errors[name as keyof typeof formState.errors];
    return {
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? `${name}-error` : undefined,
    } as const;
  };
  const errorFor = (name: keyof CheckoutFormValues) => (
    <FieldError id={`${name}-error`}>{message(formState.errors[name]?.message)}</FieldError>
  );

  if (!hydrated) {
    return (
      <div className="grid gap-8 xl:grid-cols-12 xl:gap-6" aria-busy="true">
        <Skeleton className="h-[520px] xl:col-span-7" />
        <Skeleton className="h-80 xl:col-span-4 xl:col-start-9" />
      </div>
    );
  }

  if (items.length === 0 && !submitted) {
    return (
      <div className="flex flex-col items-start gap-3.5 py-6">
        <ShoppingBag className="size-8" strokeWidth={1.25} aria-hidden />
        <h2 className="text-2xl font-medium">{t.checkout.emptyTitle}</h2>
        <p className="text-sm text-grey">{t.checkout.emptyText}</p>
        <Button asChild className="min-w-60">
          <Link href={href(ROUTES.catalog)}>
            {t.common.toCatalog}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
      </div>
    );
  }

  const data = preview.data;
  const cartBlocked = data ? !data.cart.isCheckoutReady : false;
  const errorCount = Object.keys(formState.errors).length;
  const count = items.reduce((acc, i) => acc + i.quantity, 0);
  const shippingLabel = !shipping
    ? "—"
    : data?.shipping
      ? data.shipping.amount === 0
        ? t.checkout.shippingFree
        : formatMoney(data.shipping)
      : t.checkout.shippingPriceLater;

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => {
        setSubmitError(null);
        submit.mutate(values);
      })}
      className="grid items-start gap-10 xl:grid-cols-12 xl:gap-6"
    >
      <div className="flex min-w-0 flex-col gap-10 xl:col-span-7">
        {formState.submitCount > 0 && errorCount > 0 ? (
          <Notice tone="error" role="alert" icon={<AlertCircle />}>
            {p(errorCount, t.checkout.errorsBanner)}
          </Notice>
        ) : null}
        {submitError ? (
          <Notice tone="error" role="alert" icon={<AlertCircle />}>
            <span className="flex flex-wrap gap-x-3">
              {submitError}
              <Link href={href(ROUTES.cart)} className="underline underline-offset-4">
                {t.order.backToCart}
              </Link>
            </span>
          </Notice>
        ) : null}

        <Section index="01" title={t.checkout.contactSection}>
          <div className="grid gap-4 md:grid-cols-2">
            <Label>
              <span>{t.checkout.firstName} *</span>
              <Input autoComplete="given-name" {...register("firstName")} {...fieldProps("firstName")} />
              {errorFor("firstName")}
            </Label>
            <Label>
              <span>{t.checkout.lastName} *</span>
              <Input autoComplete="family-name" {...register("lastName")} {...fieldProps("lastName")} />
              {errorFor("lastName")}
            </Label>
            <Label>
              <span>{t.checkout.phone} *</span>
              <Input type="tel" inputMode="tel" autoComplete="tel" placeholder={market.phone.placeholder} {...register("phone")} {...fieldProps("phone")} />
              {errorFor("phone")}
            </Label>
            <Label>
              <span>
                {t.checkout.email} {market.checkout.emailRequired ? "*" : <span className="font-medium text-grey">— {t.checkout.optional}</span>}
              </span>
              <Input type="email" inputMode="email" autoComplete="email" spellCheck={false} {...register("email")} {...fieldProps("email")} />
              {errorFor("email") ?? null}
              {!formState.errors.email ? (
                <FieldHint>{market.checkout.emailRequired ? t.checkout.emailHintRequired : t.checkout.emailHintOptional}</FieldHint>
              ) : null}
            </Label>
          </div>
        </Section>

        <Section index="02" title={t.checkout.shippingSection}>
          <div className="grid gap-4 md:grid-cols-2">
            <Label>
              <span>{t.checkout.country}</span>
              <NativeSelect
                value={market.code}
                disabled={isSwitching || enabled.length < 2}
                onChange={(event) => {
                  if (isMarketCode(event.target.value)) {
                    setMarket(event.target.value);
                    toast(f(t.checkout.marketChanged, { currency: t.markets[event.target.value].currency }));
                  }
                }}
              >
                {enabled.map((code) => (
                  <option key={code} value={code}>
                    {t.markets[code].country}
                  </option>
                ))}
              </NativeSelect>
              <FieldHint>{t.checkout.countryHint}</FieldHint>
            </Label>
            <Label>
              <span>{t.checkout.region} *</span>
              <NativeSelect {...register("region")} {...fieldProps("region")}>
                <option value="">{t.checkout.choose}</option>
                {market.regions.map((id) => (
                  <option key={id} value={id}>
                    {(t.regions as Record<string, string>)[id] ?? id}
                  </option>
                ))}
              </NativeSelect>
              {errorFor("region")}
            </Label>
          </div>
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="sr-only">{t.checkout.shippingSection}</legend>
            {shippingMethods.length === 0 ? <Notice>{t.checkout.noShippingMethods}</Notice> : null}
            {shippingMethods.map((method) => (
              <OptionCard
                key={method.id}
                name="shippingMethodId"
                value={method.id}
                checked={shippingMethodId === method.id}
                disabled={!method.isAvailable}
                title={method.title}
                description={method.isAvailable ? method.description : `${method.unavailableReason ?? t.checkout.unavailable} · ${t.checkout.soon}`}
                aside={method.isAvailable ? (method.price ? (method.price.amount === 0 ? t.checkout.shippingFree : formatMoney(method.price)) : t.checkout.shippingPriceLater) : t.checkout.unavailable}
                register={register("shippingMethodId")}
              />
            ))}
            {errorFor("shippingMethodId")}
          </fieldset>
        </Section>

        <Section index="03" title={t.checkout.addressSection}>
          {needsAddress ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Label>
                <span>{t.checkout.city} *</span>
                <Input autoComplete="address-level2" {...register("city")} {...fieldProps("city")} />
                {errorFor("city")}
              </Label>
              <Label>
                <span>
                  {t.checkout.postalCode} {market.checkout.postalCodeRequired ? "*" : <span className="font-medium text-grey">— {t.checkout.optional}</span>}
                </span>
                <Input inputMode="numeric" autoComplete="postal-code" maxLength={12} {...register("postalCode")} {...fieldProps("postalCode")} />
                {errorFor("postalCode")}
              </Label>
              <Label className="md:col-span-2">
                <span>{t.checkout.address} *</span>
                <Input autoComplete="street-address" placeholder={t.checkout.addressPlaceholder} {...register("addressLine")} {...fieldProps("addressLine")} />
                {errorFor("addressLine")}
              </Label>
            </div>
          ) : (
            <Notice icon={<Store />}>{t.checkout.pickupNote}</Notice>
          )}
          <Label>
            <span>
              {t.checkout.comment} <span className="font-medium text-grey">— {t.checkout.optional}</span>
            </span>
            <Textarea maxLength={500} placeholder={t.checkout.commentPlaceholder} {...register("comment")} {...fieldProps("comment")} />
            {errorFor("comment")}
          </Label>
        </Section>

        <Section index="04" title={t.checkout.paymentSection}>
          <fieldset className="grid min-w-0 gap-2 md:grid-cols-3">
            <legend className="sr-only">{t.checkout.paymentSection}</legend>
            {paymentMethods.length === 0 ? <Notice>{t.checkout.noPaymentMethods}</Notice> : null}
            {paymentMethods.map((method) => (
              <OptionCard
                key={method.id}
                name="paymentMethodId"
                value={method.id}
                checked={paymentMethodId === method.id}
                disabled={!method.isAvailable}
                title={method.title}
                description={method.isAvailable ? method.description : `${method.unavailableReason ?? t.checkout.unavailable} · ${t.checkout.soon}`}
                register={register("paymentMethodId")}
              />
            ))}
          </fieldset>
          {errorFor("paymentMethodId")}
        </Section>

        <Section index="05" title={t.checkout.consentsSection}>
          <div className="flex flex-col gap-4 text-[13px] leading-normal">
            <label className="flex cursor-pointer items-start gap-3">
              <Checkbox {...register("consentPersonalData")} {...fieldProps("consentPersonalData")} />
              <span>
                {t.checkout.consentPersonalData.split("{link}")[0]}
                <Link href={href(ROUTES.personalDataConsent)} target="_blank" className="underline underline-offset-4">
                  {t.checkout.consentPersonalDataLink}
                </Link>
                {t.checkout.consentPersonalData.split("{link}")[1]} *
              </span>
            </label>
            {errorFor("consentPersonalData")}
            <label className="flex cursor-pointer items-start gap-3">
              <Checkbox {...register("consentTerms")} {...fieldProps("consentTerms")} />
              <span>
                {t.checkout.consentTerms.split("{terms}")[0]}
                <Link href={href(ROUTES.terms)} target="_blank" className="underline underline-offset-4">
                  {t.checkout.consentTermsLink}
                </Link>
                {(t.checkout.consentTerms.split("{terms}")[1] ?? "").split("{privacy}")[0]}
                <Link href={href(ROUTES.privacy)} target="_blank" className="underline underline-offset-4">
                  {t.checkout.consentPrivacyLink}
                </Link>
                {(t.checkout.consentTerms.split("{privacy}")[1] ?? "")} *
              </span>
            </label>
            {errorFor("consentTerms")}
            <label className="flex cursor-pointer items-start gap-3 text-grey">
              <Checkbox {...register("consentMarketing")} />
              <span>{t.checkout.consentMarketing}</span>
            </label>
          </div>
        </Section>
      </div>

      {/* Состав заказа и итог */}
      <aside className="flex flex-col gap-4 bg-surface p-5 md:p-7 xl:sticky xl:top-24 xl:col-span-5 xl:col-start-8 2xl:col-span-4 2xl:col-start-9" aria-labelledby="co-summary">
        <h2 id="co-summary" className="text-xl font-semibold tracking-tight">
          {t.checkout.summarySection}
        </h2>
        {preview.isPending ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : preview.isError ? (
          <Notice tone="error" role="alert" icon={<AlertCircle />}>
            {t.checkout.previewError}
          </Notice>
        ) : data ? (
          <ul className={cn("flex flex-col gap-3 border-b border-line pb-4", preview.isFetching && "opacity-70")}>
            {data.cart.lines.map((line) => (
              <li key={line.variantId} className="grid grid-cols-[48px_1fr_auto] items-center gap-3.5">
                <ProductImage image={line.product?.image} tone={line.product?.tone ?? "#E7E4DC"} sizes="48px" className="h-16 w-12" />
                <span className="flex flex-col gap-0.5 text-[13px]">
                  <span className="font-medium">{line.product?.name ?? t.cart.statusNotFound}</span>
                  <span className="text-grey">
                    {line.product ? `${line.product.colorName} · ${line.product.sizeLabel} · ×${line.quantity}` : null}
                  </span>
                  {line.status !== "ok" ? <span className="font-medium text-error">{t.checkout.cartIssues}</span> : null}
                </span>
                <span className="text-sm font-semibold tabular">{line.lineTotal ? formatMoney(line.lineTotal) : "—"}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-between text-sm">
          <span className="text-grey">{f(t.checkout.subtotal, { n: count })}</span>
          <span className="tabular">{data?.subtotal ? formatMoney(data.subtotal) : "—"}</span>
        </div>
        <div className="flex justify-between gap-4 text-sm">
          <span className="text-grey">{t.checkout.shipping}</span>
          <span className="text-right">{shippingLabel}</span>
        </div>
        <div className="flex items-baseline justify-between border-t-2 border-divider pt-3.5">
          <span className="text-base font-semibold">{t.checkout.total}</span>
          <span className="text-[26px] font-bold tabular" data-testid="checkout-total">
            {data?.total ? formatMoney(data.total) : "—"}
          </span>
        </div>
        {data && !data.shippingIsFinal ? <p className="text-xs text-grey">{t.checkout.totalNote}</p> : null}
        {cartBlocked ? (
          <Notice tone="error" role="alert" icon={<AlertCircle />}>
            <span className="flex flex-col gap-1">
              {t.checkout.cartIssues}
              <Link href={href(ROUTES.cart)} className="underline underline-offset-4">
                {t.order.backToCart}
              </Link>
            </span>
          </Notice>
        ) : null}
        <Button type="submit" size="lg" disabled={submit.isPending || cartBlocked || preview.isPending || isSwitching} data-testid="submit-order">
          {submit.isPending ? t.checkout.submitting : isDemo ? t.checkout.submitDemo : t.checkout.submit}
          <ArrowRight className="size-5" aria-hidden />
        </Button>
        {isDemo ? (
          <>
            <button
              type="button"
              onClick={() => {
                for (const [key, value] of Object.entries(DEMO_VALUES)) setValue(key as keyof CheckoutFormValues, value as string, { shouldValidate: formState.submitCount > 0 });
                setValue("phone", market.code === "RU" ? "+7 916 123-45-67" : "+993 65 12 34 56");
                setValue("region", market.regions[0] ?? "");
                if (market.checkout.postalCodeRequired) setValue("postalCode", "101000");
              }}
              className="self-start text-[13px] font-semibold text-grey underline underline-offset-4 hover:text-ink"
            >
              {t.checkout.fillDemo}
            </button>
          </>
        ) : null}
        <Link href={href(ROUTES.cart)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <ArrowLeft className="size-4" aria-hidden />
          {t.checkout.back}
        </Link>
      </aside>
    </form>
  );
}
