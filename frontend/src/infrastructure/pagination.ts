import type { CatalogQuery } from "@/domain/models/catalog";

/** Максимальный размер страницы, который frontend запрашивает у backend. */
export const MAX_PAGE_SIZE = 96;

/**
 * Каталог использует «Показать ещё» с состоянием в URL (?page=3 = загружены 3 страницы).
 * Чтобы после перезагрузки показать те же товары одним запросом, у backend запрашивается
 * первая страница размером page * pageSize (с ограничением MAX_PAGE_SIZE).
 */
export function cumulativePagination(query: Pick<CatalogQuery, "page" | "pageSize">): { page: number; pageSize: number } {
  return { page: 1, pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, query.page) * query.pageSize) };
}
