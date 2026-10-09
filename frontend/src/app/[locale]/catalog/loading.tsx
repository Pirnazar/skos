import { ProductCardSkeleton } from "@/components/product/product-card";
import { Skeleton } from "@/components/ui/misc";

export default function CatalogLoading() {
  return (
    <div className="container-skos pt-6 pb-20" aria-busy="true">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-6 h-14 w-64" />
      <div className="mt-6 flex gap-1.5">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-28" />
        ))}
      </div>
      <div className="mt-10 grid grid-cols-2 gap-x-2 gap-y-7 md:grid-cols-3 xl:grid-cols-4 xl:gap-6">
        {Array.from({ length: 8 }, (_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
