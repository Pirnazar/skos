import * as React from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden className={cn("bg-skeleton animate-pulse-soft", className)} {...props} />;
}

export function Kicker({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("kicker text-accent", className)} {...props} />;
}

/** Заголовок секции из макетов: kicker «01 — …» + крупный H2, сверху 2px-разделитель. */
export function SectionHeading({
  kicker,
  title,
  action,
  as: Tag = "h2",
  className,
  ruled = true,
  id,
}: {
  kicker?: React.ReactNode;
  title: React.ReactNode;
  action?: React.ReactNode;
  as?: "h1" | "h2";
  className?: string;
  ruled?: boolean;
  id?: string;
}) {
  return (
    <div
      className={cn(
        "mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 md:mb-7",
        ruled && "border-t-2 border-divider pt-7",
        className,
      )}
    >
      <div className="flex flex-col gap-3">
        {kicker ? <Kicker>{kicker}</Kicker> : null}
        <Tag id={id} className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] md:text-4xl xl:text-[44px]">
          {title}
        </Tag>
      </div>
      {action}
    </div>
  );
}

export function Badge({ className, tone = "light", ...props }: React.ComponentProps<"span"> & { tone?: "light" | "dark" | "sand" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-1.5 text-[10px] leading-none font-bold tracking-[0.12em] uppercase",
        tone === "light" && "bg-bg text-ink",
        tone === "dark" && "bg-ink text-bg",
        tone === "sand" && "bg-sand text-ink",
        className,
      )}
      {...props}
    />
  );
}

/** Служебная плашка: демо-данные, черновики, недоступные функции. */
export function Notice({
  className,
  tone = "tint",
  icon,
  children,
  role = "note",
}: {
  className?: string;
  tone?: "tint" | "sand" | "error" | "outline";
  icon?: React.ReactNode;
  children: React.ReactNode;
  role?: "note" | "status" | "alert";
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex items-start gap-2.5 px-3.5 py-3 text-[13px] leading-normal",
        tone === "tint" && "bg-tint",
        tone === "sand" && "bg-sand font-medium",
        tone === "error" && "border-[1.5px] border-error font-semibold text-error",
        tone === "outline" && "border border-ink",
        className,
      )}
    >
      {icon ? <span className="mt-px shrink-0 [&_svg]:size-4">{icon}</span> : null}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
