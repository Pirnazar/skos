"use client";

import { useEffect } from "react";
import { useI18n } from "@/i18n/client";
import { ErrorState } from "@/components/common/error-state";

export default function CatalogError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <ErrorState title={t.catalog.errorTitle} text={t.catalog.errorText} onRetry={retry} />;
}
