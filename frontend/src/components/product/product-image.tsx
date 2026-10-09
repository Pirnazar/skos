import Image from "next/image";
import { ImageOff } from "lucide-react";
import type { ProductImage as ProductImageModel } from "@/domain/models/product";
import { cn } from "@/lib/utils";

/**
 * Фото товара с нейтральным фоном-подложкой. Если фото нет — понятное состояние «Фото скоро появится».
 * Демо-иллюстрации маленького разрешения, поэтому изображение заполняет блок через object-cover.
 */
export function ProductImage({
  image,
  tone,
  sizes,
  priority = false,
  noPhotoLabel,
  className,
  imageClassName,
  fit = "cover",
}: {
  image: ProductImageModel | null | undefined;
  tone: string;
  sizes: string;
  priority?: boolean;
  noPhotoLabel?: string;
  className?: string;
  imageClassName?: string;
  fit?: "cover" | "contain";
}) {
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ backgroundColor: tone }}>
      {image ? (
        <Image
          src={image.url}
          alt={image.alt}
          fill
          sizes={sizes}
          loading={priority ? "eager" : "lazy"}
          className={cn(fit === "cover" ? "object-cover" : "object-contain", imageClassName)}
        />
      ) : noPhotoLabel ? (
        <span className="absolute inset-0 flex flex-col items-start justify-end gap-2 p-4 text-grey">
          <ImageOff className="size-[22px]" aria-hidden strokeWidth={1.5} />
          <span className="text-xs leading-snug">{noPhotoLabel}</span>
        </span>
      ) : null}
    </div>
  );
}
