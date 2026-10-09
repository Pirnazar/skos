"use client";

import { NotFoundView } from "@/components/common/not-found-view";
import { useI18n } from "@/i18n/client";

export default function ProductNotFound() {
  const { t } = useI18n();
  return <NotFoundView title={t.errors.productNotFoundTitle} text={t.errors.productNotFoundText} />;
}
