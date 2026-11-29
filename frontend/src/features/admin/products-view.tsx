"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Upload,
  Plus,
  Search,
  ImageIcon,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { adminApi, adminOptions, date, money } from "./client";
import type { Page, Price, Row } from "./types";
import {
  Badge,
  Empty,
  ErrorBox,
  Heading,
  Loading,
  Modal,
  useAction,
  useCan,
} from "./ui";

type ProductRow = Row & {
  id: string;
  name: string;
  sku: string;
  categoryName: string;
  status: string;
  price?: Price | null;
  imageUrl?: string | null;
  totalAvailable: number;
  variantCount: number;
  updatedAt?: string;
};
type ImportReport = {
  dryRun: boolean;
  rows: number;
  productsCreated: number;
  productsUpdated: number;
  variantsCreated: number;
  variantsUpdated: number;
  errors: Row[];
};

export function ProductsView() {
  const canWrite = useCan("catalog.write"),
    canPublish = useCan("catalog.publish"),
    canInventory = useCan("inventory.write");
  const canImport = canWrite && canInventory;
  const [page, setPage] = useState(1),
    [search, setSearch] = useState("");
  const [status, setStatus] = useState(""),
    [category, setCategory] = useState(""),
    [sort, setSort] = useState("updated");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState("");
  const [bulkReport, setBulkReport] = useState<{
    updated: number;
    errors: Record<string, string>;
  } | null>(null);
  const [importOpen, setImportOpen] = useState(false),
    [importFile, setImportFile] = useState<File | null>(null),
    [report, setReport] = useState<ImportReport | null>(null);
  const [localError, setLocalError] = useState<Error | null>(null);
  const action = useAction();
  const params = new URLSearchParams({
    page: String(page),
    page_size: "20",
    sort,
  });
  if (search) params.set("q", search);
  if (status) params.set("status", status);
  if (category) params.set("category_id", category);
  const products = useQuery({
    queryKey: ["admin", "products", params.toString()],
    queryFn: () => adminApi<Page<ProductRow>>(`products?${params}`),
  });
  const categories = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: () => adminOptions<Row>("categories"),
  });
  const rows = products.data?.items ?? [],
    total = products.data?.total ?? 0;
  function reset() {
    setPage(1);
    setSelected([]);
    setBulkReport(null);
  }
  function toggle(id: string) {
    setSelected((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }
  async function bulk() {
    try {
      setBulkReport(
        (await action.mutateAsync({
          path: "products/bulk",
          body: { productIds: selected, action: bulkAction },
        })) as { updated: number; errors: Record<string, string> },
      );
      setSelected([]);
      setBulkAction("");
    } catch {
      /* useAction displays the error and keeps the selection for retry. */
    }
  }
  async function importCsv(dryRun: boolean) {
    if (!importFile) return;
    setLocalError(null);
    if (importFile.size > 5 * 1024 * 1024) {
      setLocalError(new Error("Максимальный размер CSV — 5 МБ."));
      return;
    }
    const body = new FormData();
    body.set("file", importFile);
    body.set("dry_run", String(dryRun));
    try {
      setReport(
        (await action.mutateAsync({
          path: "products/import",
          body,
        })) as ImportReport,
      );
    } catch {
      /* ErrorBox uses the mutation error. */
    }
  }
  function photo(row: ProductRow) {
    // Media URLs are supplied by the backend and may point at the local object storage.
    return row.imageUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={row.imageUrl} alt="" loading="lazy" />
    ) : (
      <ImageIcon size={20} />
    );
  }
  function price(row: ProductRow) {
    return (
      <>
        <strong>{money(row.price)}</strong>
        {row.price?.compareAtAmount != null &&
          row.price.compareAtAmount > row.price.amount && (
            <del>
              {money({
                currency: row.price.currency,
                amount: row.price.compareAtAmount,
              })}
            </del>
          )}
      </>
    );
  }
  return (
    <>
      <Heading title="Все товары" eyebrow="Каталог">
        {canImport && (
          <button
            className="a-button"
            onClick={() => {
              setImportOpen(true);
              setReport(null);
              setLocalError(null);
              action.reset();
            }}
          >
            <Upload size={15} />
            Импорт
          </button>
        )}
        <a className="a-button" href="/api/admin/products/export.csv">
          <Download size={15} />
          Экспорт CSV
        </a>
        {canWrite && (
          <Link className="a-button a-primary" href="/admin/products/new">
            <Plus size={16} />
            Добавить товар
          </Link>
        )}
      </Heading>
      <div className="a-catalog-tabs" role="group" aria-label="Статус товаров">
        {(
          [
            ["", "Все"],
            ["published", "Активные"],
            ["draft", "Черновики"],
            ["hidden", "Скрытые"],
            ["archived", "Архив"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            aria-pressed={status === value}
            onClick={() => {
              setStatus(value);
              reset();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="a-product-filters">
        <form
          className="a-search"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            setSearch(String(new FormData(event.currentTarget).get("q") ?? ""));
            reset();
          }}
        >
          <Search size={16} />
          <input
            name="q"
            placeholder="Название или SKU"
            aria-label="Поиск"
            maxLength={100}
          />
          <button className="a-icon-button" aria-label="Найти">
            <ChevronRight size={16} />
          </button>
        </form>
        <select
          aria-label="Категория товаров"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            reset();
          }}
        >
          <option value="">Все категории</option>
          {categories.data?.map((row) => (
            <option key={String(row.id)} value={String(row.id)}>
              {String(row.name)}
            </option>
          ))}
        </select>
        <select
          aria-label="Сортировка товаров"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value);
            reset();
          }}
        >
          {[
            ["updated", "Сначала обновлённые"],
            ["created", "Сначала новые"],
            ["name", "По названию"],
            ["sku", "По артикулу"],
            ["popularity", "По популярности"],
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox
        error={products.error ?? categories.error}
        retry={() => {
          void products.refetch();
          void categories.refetch();
        }}
      />
      <ErrorBox error={!importOpen ? action.error : null} />
      {selected.length > 0 && (
        <div className="a-bulk-bar">
          <strong>Выбрано: {selected.length}</strong>
          <select
            aria-label="Массовое действие"
            value={bulkAction}
            onChange={(event) => setBulkAction(event.target.value)}
          >
            <option value="">Выберите действие…</option>
            {canPublish &&
              ["publish", "hide", "archive"].map((value, i) => (
                <option key={value} value={value}>
                  {["Опубликовать", "Скрыть", "Архивировать"][i]}
                </option>
              ))}
          </select>
          <button
            className="a-button a-primary"
            disabled={!bulkAction || action.isPending}
            onClick={() => void bulk()}
          >
            Применить
          </button>
          <button className="a-link" onClick={() => setSelected([])}>
            Снять выбор
          </button>
        </div>
      )}
      {bulkReport && (
        <div className="a-notice" role="status">
          Обновлено товаров: {bulkReport.updated}
          {Object.keys(bulkReport.errors).length > 0 && (
            <p>
              Не удалось изменить:{" "}
              {Object.values(bulkReport.errors).join(" · ")}
            </p>
          )}
        </div>
      )}
      {products.isPending ? (
        <Loading />
      ) : (
        products.isSuccess &&
        (rows.length ? (
          <>
            <div className="a-product-desktop a-table-wrap">
              <table className="a-table a-products-table">
                <thead>
                  <tr>
                    {canWrite && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Выбрать товары на странице"
                          checked={
                            rows.length > 0 &&
                            rows.every((row) => selected.includes(row.id))
                          }
                          onChange={(event) =>
                            setSelected(
                              event.target.checked
                                ? rows.map((row) => row.id)
                                : [],
                            )
                          }
                        />
                      </th>
                    )}
                    <th>Название · SKU</th>
                    <th>Категория</th>
                    <th>Цена</th>
                    <th>Остаток</th>
                    <th>Статус</th>
                    <th>Обновлён</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      {canWrite && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Выбрать ${row.name}`}
                            checked={selected.includes(row.id)}
                            onChange={() => toggle(row.id)}
                          />
                        </td>
                      )}
                      <td>
                        <Link
                          className="a-product-name"
                          href={`/admin/products/${row.id}`}
                        >
                          <span className="a-product-thumb">{photo(row)}</span>
                          <span>
                            <strong>{row.name}</strong>
                            <small>{row.sku}</small>
                          </span>
                        </Link>
                      </td>
                      <td>{row.categoryName}</td>
                      <td className="a-product-price">{price(row)}</td>
                      <td>
                        <span
                          className={row.totalAvailable === 0 ? "a-danger" : ""}
                        >
                          {row.totalAvailable} шт.
                        </span>
                        <small className="a-product-meta">
                          {row.variantCount} вариантов
                        </small>
                      </td>
                      <td>
                        <Badge value={row.status} />
                      </td>
                      <td>{date(row.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="a-product-cards">
              {rows.map((row) => (
                <article key={row.id}>
                  {canWrite && (
                    <input
                      type="checkbox"
                      aria-label={`Выбрать ${row.name}`}
                      checked={selected.includes(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  )}
                  <Link
                    className="a-product-thumb"
                    href={`/admin/products/${row.id}`}
                    aria-label={`Открыть ${row.name}`}
                  >
                    {photo(row)}
                  </Link>
                  <div>
                    <Link href={`/admin/products/${row.id}`}>
                      <strong>{row.name}</strong>
                    </Link>
                    <small className="a-product-meta">
                      {row.sku} · {row.categoryName}
                    </small>
                    <div className="a-product-price">{price(row)}</div>
                    <div className="a-product-card-foot">
                      <Badge value={row.status} />
                      <span>{row.totalAvailable} шт.</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          <Empty text="Товары не найдены" />
        ))
      )}
      <div className="a-pagination">
        <span>
          {total ? `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)}` : "0"}{" "}
          из {total}
        </span>
        <button
          className="a-icon-button"
          aria-label="Предыдущая страница"
          disabled={page === 1 || products.isFetching}
          onClick={() => {
            setPage(page - 1);
            setSelected([]);
          }}
        >
          <ChevronLeft size={16} />
        </button>
        <strong>
          {page} / {Math.max(1, Math.ceil(total / 20))}
        </strong>
        <button
          className="a-icon-button"
          aria-label="Следующая страница"
          disabled={page * 20 >= total || products.isFetching}
          onClick={() => {
            setPage(page + 1);
            setSelected([]);
          }}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      {importOpen && (
        <Modal title="Импорт товаров из CSV" close={() => setImportOpen(false)}>
          <div className="a-form">
            <p className="a-muted">
              Загрузите CSV в формате экспорта SKOS, в кодировке UTF-8. Сначала
              проверьте файл: изменения появятся после нажатия «Импортировать».
            </p>
            <label className="a-field">
              <span>CSV-файл</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  setImportFile(event.target.files?.[0] ?? null);
                  setReport(null);
                }}
              />
            </label>
            <ErrorBox error={localError ?? action.error} />
            {report && (
              <div className="a-import-report" role="status">
                <p>
                  {report.dryRun ? "Результат проверки" : "Импорт завершён"}:{" "}
                  {report.rows} строк
                </p>
                <p>
                  Новых товаров: {report.productsCreated} · Обновлено:{" "}
                  {report.productsUpdated}
                </p>
                {report.errors.map((error, i) => (
                  <p className="a-danger" key={i}>
                    {Object.entries(error)
                      .map(([key, value]) => `${key}: ${value}`)
                      .join(" · ")}
                  </p>
                ))}
              </div>
            )}
            <div className="a-form-footer">
              <button
                className="a-button"
                disabled={!importFile || action.isPending}
                onClick={() => void importCsv(true)}
              >
                Проверить файл
              </button>
              <button
                className="a-button a-primary"
                disabled={
                  !report?.dryRun ||
                  report.errors.length > 0 ||
                  action.isPending
                }
                onClick={() => void importCsv(false)}
              >
                Импортировать
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
