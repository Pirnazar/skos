"use client";

import { useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import type { CatalogFacets, FacetOption } from "@/domain/models/catalog";
import type { CurrencyCode } from "@/domain/models/money";
import { useI18n } from "@/i18n/client";
import type { CatalogUrlState } from "@/features/catalog/url-state";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type ListKey = "categories" | "sizes" | "colors" | "materials";

function FilterGroup({ title, count, children, defaultOpen = true }: { title: string; count?: number; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group/filter border-t border-line">
      <summary className="flex h-14 list-none items-center justify-between text-sm font-semibold">
        <span className="flex items-center gap-2">
          {title}
          {count ? <span className="bg-accent px-1.5 text-[11px] leading-[18px] font-bold text-bg">{count}</span> : null}
        </span>
        <Plus className="size-4 group-open/filter:hidden" aria-hidden />
        <Minus className="hidden size-4 group-open/filter:block" aria-hidden />
      </summary>
      <div className="flex flex-col gap-0.5 pb-5">{children}</div>
    </details>
  );
}

function CheckOption({ option, checked, onToggle }: { option: FacetOption; checked: boolean; onToggle: () => void }) {
  const disabled = option.count === 0 && !checked;
  return (
    <label className={cn("flex min-h-9 items-center gap-3 text-sm font-medium", disabled ? "cursor-not-allowed text-muted" : "cursor-pointer")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        className="peer size-[18px] shrink-0 cursor-pointer appearance-none border-[1.5px] border-divider bg-transparent bg-center bg-no-repeat checked:border-accent checked:bg-accent checked:bg-[url('data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2024%2024%22%20fill=%22none%22%20stroke=%22%23F6F5F0%22%20stroke-width=%223%22%3E%3Cpath%20d=%22M5%2012l5%205L20%207%22/%3E%3C/svg%3E')] checked:bg-[length:13px] disabled:opacity-50"
      />
      {option.hex ? (
        <span aria-hidden className="size-3.5 shrink-0 shadow-[inset_0_0_0_1px_rgb(32_37_34/0.25)]" style={{ backgroundColor: option.hex }} />
      ) : null}
      <span className="flex-1">{option.label}</span>
      <span className="text-xs text-grey tabular">{option.count}</span>
    </label>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-10 w-full items-center justify-between text-left text-sm font-medium"
    >
      {label}
      <span className={cn("relative h-[22px] w-10 shrink-0 transition-colors", checked ? "bg-accent" : "bg-neutral-300")}>
        <span className={cn("absolute top-[3px] size-4 bg-bg transition-[left]", checked ? "left-[21px]" : "left-[3px]")} />
      </span>
    </button>
  );
}

function PriceFilter({
  state,
  bounds,
  currency,
  onApply,
}: {
  state: CatalogUrlState;
  bounds: CatalogFacets["price"];
  currency: CurrencyCode;
  onApply: (min: number | null, max: number | null) => void;
}) {
  const { t } = useI18n();
  const [min, setMin] = useState(state.priceMin?.toString() ?? "");
  const [max, setMax] = useState(state.priceMax?.toString() ?? "");
  const urlKey = `${state.priceMin ?? ""}-${state.priceMax ?? ""}`;
  const [syncedKey, setSyncedKey] = useState(urlKey);
  if (syncedKey !== urlKey) {
    setSyncedKey(urlKey);
    setMin(state.priceMin?.toString() ?? "");
    setMax(state.priceMax?.toString() ?? "");
  }

  const parse = (v: string) => (/^\d{1,8}$/.test(v.trim()) ? Number(v.trim()) : null);
  const placeholderMin = bounds ? String(Math.floor(bounds.min.amount / 100)) : "";
  const placeholderMax = bounds ? String(Math.ceil(bounds.max.amount / 100)) : "";

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        let a = parse(min);
        let b = parse(max);
        if (a !== null && b !== null && a > b) [a, b] = [b, a];
        onApply(a, b);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1.5 text-xs text-grey">
          <span>
            {t.catalog.priceFrom}, {currency}
          </span>
          <input
            inputMode="numeric"
            value={min}
            onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))}
            placeholder={placeholderMin}
            className="h-11 border border-divider bg-surface px-2.5 text-ink tabular"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs text-grey">
          <span>
            {t.catalog.priceTo}, {currency}
          </span>
          <input
            inputMode="numeric"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))}
            placeholder={placeholderMax}
            className="h-11 border border-divider bg-surface px-2.5 text-ink tabular"
          />
        </label>
      </div>
      <Button type="submit" variant="secondary" size="sm" align="center">
        {t.catalog.priceApply}
      </Button>
    </form>
  );
}

export function FilterPanel({
  facets,
  state,
  currency,
  onToggle,
  onChange,
}: {
  facets: CatalogFacets;
  state: CatalogUrlState;
  currency: CurrencyCode;
  onToggle: (key: ListKey, value: string) => void;
  onChange: (patch: Partial<CatalogUrlState>) => void;
}) {
  const { t } = useI18n();
  const selected = (key: ListKey) => state[key] ?? [];
  const sizeGroups = [...new Set(facets.sizes.map((s) => s.group ?? "one"))];

  return (
    <div className="flex flex-col border-b border-line">
      <FilterGroup title={t.catalog.category} count={selected("categories").length}>
        {facets.categories.map((option) => (
          <CheckOption key={option.value} option={option} checked={selected("categories").includes(option.value)} onToggle={() => onToggle("categories", option.value)} />
        ))}
      </FilterGroup>

      <FilterGroup title={t.catalog.size} count={selected("sizes").length}>
        {sizeGroups.map((group) => (
          <fieldset key={group} className="flex flex-col gap-2 pb-3">
            <legend className="pb-2 text-xs text-grey">{t.catalog.sizeGroups[group as keyof typeof t.catalog.sizeGroups] ?? group}</legend>
            <div className="grid grid-cols-5 gap-1">
              {facets.sizes
                .filter((s) => (s.group ?? "one") === group)
                .map((size) => {
                  const on = selected("sizes").includes(size.value);
                  const disabled = size.count === 0 && !on;
                  return (
                    <button
                      key={size.value}
                      type="button"
                      aria-pressed={on}
                      disabled={disabled}
                      onClick={() => onToggle("sizes", size.value)}
                      className={cn(
                        "h-10 border text-[13px] font-semibold",
                        on ? "border-ink bg-ink text-bg" : "border-line hover:border-ink",
                        disabled && "text-muted line-through",
                      )}
                    >
                      {size.label}
                    </button>
                  );
                })}
            </div>
          </fieldset>
        ))}
      </FilterGroup>

      <FilterGroup title={t.catalog.color} count={selected("colors").length}>
        {facets.colors.map((option) => (
          <CheckOption key={option.value} option={option} checked={selected("colors").includes(option.value)} onToggle={() => onToggle("colors", option.value)} />
        ))}
      </FilterGroup>

      <FilterGroup title={t.catalog.material} count={selected("materials").length}>
        {facets.materials.map((option) => (
          <CheckOption key={option.value} option={option} checked={selected("materials").includes(option.value)} onToggle={() => onToggle("materials", option.value)} />
        ))}
      </FilterGroup>

      <FilterGroup title={t.catalog.price} count={(state.priceMin != null ? 1 : 0) + (state.priceMax != null ? 1 : 0)}>
        <PriceFilter state={state} bounds={facets.price} currency={currency} onApply={(priceMin, priceMax) => onChange({ priceMin, priceMax })} />
      </FilterGroup>

      <FilterGroup title={t.catalog.availability} count={(state.inStock ? 1 : 0) + (state.onlyNew ? 1 : 0)}>
        <Switch label={t.catalog.onlyInStock} checked={!!state.inStock} onChange={(inStock) => onChange({ inStock })} />
        <Switch label={t.catalog.onlyNew} checked={!!state.onlyNew} onChange={(onlyNew) => onChange({ onlyNew })} />
      </FilterGroup>
    </div>
  );
}
