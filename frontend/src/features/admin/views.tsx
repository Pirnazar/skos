"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Download,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Upload,
  Users,
} from "lucide-react";
import { adminApi, adminOptions, money, statusLabels } from "./client";
import { settingFields, settingLabels, type Resource } from "./resources";
import type { Money, Page, Row, Sales, Summary, Stock } from "./types";
import {
  Badge,
  Cell,
  Empty,
  ErrorBox,
  FieldsForm,
  Heading,
  Loading,
  Modal,
  Panel,
  Table,
  useAction,
  useAdmin,
  useCan,
} from "./ui";
function dateRange(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - days + 1);
  const iso = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  return { from: iso(start), to: iso(end) };
}
export function Dashboard({ analyticsOnly }: { analyticsOnly: boolean }) {
  const router = useRouter();
  const canCustomers = useCan("customers.read");
  const [days, setDays] = useState(7);
  const [range, setRange] = useState(() => dateRange(7));
  const [currency, setCurrency] = useState("");
  const [metric, setMetric] = useState("revenue");
  const canAnalytics = useCan("analytics.read"),
    canOrders = useCan("orders.read"),
    canInventory = useCan("inventory.read"),
    canCatalog = useCan("catalog.write");
  const query = `date_from=${range.from}&date_to=${range.to}`;
  const summary = useQuery({
    queryKey: ["admin", "summary", query],
    queryFn: () => adminApi<Summary>(`dashboard/summary?${query}`),
    enabled: !analyticsOnly,
  });
  const sales = useQuery({
    queryKey: ["admin", "sales", query],
    queryFn: () => adminApi<Sales>(`analytics/sales?${query}`),
    enabled: canAnalytics,
  });
  const recent = useQuery({
    queryKey: ["admin", "recent-orders"],
    queryFn: () => adminApi<Page<Row>>("orders?page_size=5"),
    enabled: !analyticsOnly && canOrders,
  });
  const canReturns = useCan("returns.read");
  const awaitingShipment = useQuery({
    queryKey: ["admin", "awaiting-shipment"],
    queryFn: () => adminApi<Page<Row>>("orders?status=packed&page_size=1"),
    enabled: !analyticsOnly && canOrders,
  });
  const returns = useQuery({
    queryKey: ["admin", "returns-count"],
    queryFn: () => adminApi<Page<Row>>("returns?page_size=1"),
    enabled: !analyticsOnly && canReturns,
  });
  const data = summary.data;
  const chartCurrency =
    currency ||
    data?.revenue[0]?.currency ||
    sales.data?.points[0]?.currency ||
    "RUB";
  const points = (sales.data?.points ?? []).filter(
    (p) => p.currency === chartCurrency,
  );
  const max = Math.max(
    ...points.map((p) => (metric === "orders" ? p.orders : p.revenue.amount)),
    1,
  );
  return (
    <>
      <Heading
        title={analyticsOnly ? "Аналитика продаж" : "Главная"}
        eyebrow="Обзор"
      >
        <div className="a-segment">
          {[1, 7, 30, 90].map((value) => (
            <button
              key={value}
              aria-pressed={days === value}
              onClick={() => {
                setDays(value);
                setRange(dateRange(value));
              }}
            >
              {value === 1 ? "Сегодня" : `${value} дней`}
            </button>
          ))}
        </div>
        <button
          className="a-icon-button"
          aria-label="Обновить сводку"
          onClick={() => {
            void summary.refetch();
            if (canAnalytics) void sales.refetch();
            if (canOrders) void recent.refetch();
            if (canOrders) void awaitingShipment.refetch();
            if (canReturns) void returns.refetch();
          }}
        >
          <RefreshCw size={17} />
        </button>
      </Heading>
      <div className="a-toolbar">
        <form
          className="a-date-range"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setDays(0);
            setRange({
              from: String(form.get("from")),
              to: String(form.get("to")),
            });
          }}
          key={`${range.from}-${range.to}`}
        >
          <input
            type="date"
            name="from"
            aria-label="Начало периода"
            defaultValue={range.from}
            max={range.to}
            required
          />
          <span>—</span>
          <input
            type="date"
            name="to"
            aria-label="Конец периода"
            defaultValue={range.to}
            min={range.from}
            required
          />
          <button className="a-button a-small">Применить</button>
        </form>
        <span className="a-muted">Данные за выбранный период</span>
      </div>
      <ErrorBox error={summary.error} retry={() => void summary.refetch()} />
      {summary.isPending && !analyticsOnly && <Loading />}
      {data && (
        <div className="a-kpis">
          {[
            {
              label: "Выручка (оплачено)",
              value:
                data.revenue.map(money).join(" / ") || "Нет оплаченных заказов",
              note: "После возвратов, по каждой валюте",
              title: data.definitions.revenue,
            },
            {
              label: "Заказы",
              value: data.ordersCount,
              note: `${data.ordersToday} сегодня`,
            },
            {
              label: "Средний чек",
              value: data.averageOrderValue.map(money).join(" / ") || "—",
              note: "По оплаченным заказам",
            },
            {
              label: "Конверсия сайта",
              value: "Нет данных",
              note: "Статистика посещений недоступна",
            },
            {
              label: "В обработке",
              value: data.pendingProcessing,
              note: "Заказы, ожидающие обработки",
            },
            {
              label: "Ждут отправки",
              value: canOrders ? (awaitingShipment.data?.total ?? "—") : "—",
              note: awaitingShipment.isError
                ? "Не удалось загрузить"
                : "Статус «Упакован»",
            },
            {
              label: "Низкие остатки",
              value: data.lowStock.total,
              note: "Вариантов на пороге или ниже",
            },
            {
              label: "Возвраты",
              value: canReturns ? (returns.data?.total ?? "—") : "—",
              note: returns.isError
                ? "Не удалось загрузить"
                : "Заявки на возврат",
            },
          ].map((kpi) => (
            <div className="a-kpi" key={kpi.label} title={kpi.title}>
              <span>{kpi.label}</span>
              <strong>{kpi.value}</strong>
              <small>{kpi.note}</small>
            </div>
          ))}
        </div>
      )}
      <div className="a-dashboard-grid">
        <Panel
          title={metric === "orders" ? "Динамика заказов" : "Динамика выручки"}
          extra={
            <div className="a-chart-controls">
              <div className="a-segment">
                {[
                  ["revenue", "Выручка"],
                  ["orders", "Заказы"],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    aria-pressed={metric === key}
                    onClick={() => setMetric(key!)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                aria-label="Валюта графика"
                value={chartCurrency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                <option>RUB</option>
              </select>
            </div>
          }
        >
          {!canAnalytics ? (
            <div className="a-panel-body a-muted">
              Для просмотра графика требуется право analytics.read.
            </div>
          ) : (
            <>
              <ErrorBox
                error={sales.error}
                retry={() => void sales.refetch()}
              />
              {sales.isPending ? (
                <Loading />
              ) : points.length ? (
                <div className="a-chart">
                  <div className="a-chart-top">
                    <span>
                      Максимум{" "}
                      {metric === "orders"
                        ? `${max} заказов`
                        : money({ amount: max, currency: chartCurrency })}
                    </span>
                    <span>
                      {range.from} — {range.to}
                    </span>
                  </div>
                  <div
                    className="a-bars"
                    aria-label={`${metric === "orders" ? "Заказы" : "Выручка"} в ${chartCurrency} по дням`}
                  >
                    {points.map((point) => (
                      <div key={point.date} className="a-bar-column">
                        <span
                          className="a-bar"
                          style={{
                            height: `${Math.max(1, ((metric === "orders" ? point.orders : point.revenue.amount) / max) * 100)}%`,
                          }}
                          title={`${point.date}: ${money(point.revenue)} · ${point.orders} заказов`}
                        />
                        <small>
                          {point.date.slice(8)}.{point.date.slice(5, 7)}
                        </small>
                      </div>
                    ))}
                  </div>
                  <div className="a-chart-bottom">
                    Оплачено минус возвращено · валюты учитываются отдельно
                  </div>
                </div>
              ) : (
                <Empty text="Нет продаж за этот период" />
              )}
            </>
          )}
        </Panel>
        {!analyticsOnly && (
          <Panel title="Быстрые действия">
            <div className="a-quick-actions">
              {[
                {
                  href: "/admin/products/new",
                  label: "Добавить товар",
                  Icon: Plus,
                  show: canCatalog,
                },
                {
                  href: "/admin/orders",
                  label: "Обработать заказы",
                  Icon: ShoppingBag,
                  show: canOrders,
                },
                {
                  href: "/admin/inventory",
                  label: "Проверить остатки",
                  Icon: Package,
                  show: canInventory,
                },
                {
                  href: "/admin/customers",
                  label: "Клиенты",
                  Icon: Users,
                  show: canCustomers,
                },
              ]
                .filter((item) => item.show)
                .map(({ href, label, Icon }) => (
                  <Link key={href} href={href}>
                    <Icon size={20} />
                    <span>{label}</span>
                    <ArrowRight size={14} />
                  </Link>
                ))}
            </div>
          </Panel>
        )}
      </div>
      {data && (
        <>
          <div className="a-dashboard-grid">
            <Panel title="Требует внимания">
              <div className="a-attention">
                <Link href={canOrders ? "/admin/orders" : "/admin"}>
                  <span>Заказы в обработке</span>
                  <strong>{data.pendingProcessing}</strong>
                  <ArrowRight size={16} />
                </Link>
                <Link href={canOrders ? "/admin/orders" : "/admin"}>
                  <span>Проблемы с заказами</span>
                  <strong>{data.requiresAttention}</strong>
                  <ArrowRight size={16} />
                </Link>
                <Link
                  href={canInventory ? "/admin/inventory?stock=low" : "/admin"}
                >
                  <span>Низкий остаток</span>
                  <strong>{data.lowStock.total}</strong>
                  <ArrowRight size={16} />
                </Link>
              </div>
            </Panel>
            <Panel title="Самые продаваемые товары">
              {data.topProducts.length ? (
                data.topProducts.slice(0, 5).map((product, index) => (
                  <div
                    className="a-top-product"
                    key={`${product.productId}-${product.gross.currency}`}
                  >
                    <span className="a-muted">0{index + 1}</span>
                    <div>
                      <strong>{product.name}</strong>
                      <small>{product.sku}</small>
                    </div>
                    <span>
                      {product.unitsSold} шт.
                      <small>{money(product.gross)}</small>
                    </span>
                  </div>
                ))
              ) : (
                <Empty text="Нет продаж за период" />
              )}
            </Panel>
          </div>
          {canOrders && (
            <Panel
              title="Последние заказы"
              extra={
                <Link className="a-link" href="/admin/orders">
                  Все заказы <ArrowRight size={14} />
                </Link>
              }
            >
              <ErrorBox
                error={recent.error}
                retry={() => void recent.refetch()}
              />
              {recent.isPending ? (
                <Loading />
              ) : (
                <Table
                  rows={recent.data?.items ?? []}
                  columns={[
                    ["number", "Заказ"],
                    ["customerName", "Покупатель"],
                    ["status", "Статус"],
                    ["total", "Сумма"],
                    ["createdAt", "Создан"],
                  ]}
                  onOpen={(row) => router.push(`/admin/orders/${row.id}`)}
                />
              )}
            </Panel>
          )}
        </>
      )}
    </>
  );
}
export function ResourceView({
  section,
  resource,
}: {
  section: string;
  resource: Resource;
}) {
  const router = useRouter();
  const admin = useAdmin();
  const canWrite = useCan(resource.write);
  const canExport = useCan(
    section === "orders" ? "orders.export" : "catalog.read",
  );
  const [page, setPage] = useState(1);
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [filter, setFilter] = useState(
    resource.statuses?.includes(searchParams.get("status") ?? "")
      ? searchParams.get("status")!
      : "",
  );
  const [stock, setStock] = useState(
    ["all", "low", "out"].includes(searchParams.get("stock") ?? "")
      ? searchParams.get("stock")!
      : "all",
  );
  const [editor, setEditor] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [adjustment, setAdjustment] = useState<Stock | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [fileError, setFileError] = useState<Error | null>(null);
  const action = useAction();
  const params = new URLSearchParams();
  if (resource.paginated) {
    params.set("page", String(page));
    params.set("page_size", "20");
  }
  if (resource.search && search) params.set("q", search);
  if (filter) params.set("status", filter);
  if (section === "inventory") params.set("stock", stock);
  const query = useQuery({
    queryKey: ["admin", section, params.toString()],
    queryFn: () => adminApi<Page<Row> | Row[]>(`${section}?${params}`),
  });
  const rows = Array.isArray(query.data)
    ? query.data
    : (query.data?.items ?? []);
  const warehouses = useQuery({
    queryKey: ["admin", "warehouses"],
    queryFn: () => adminOptions<Row>("warehouses"),
    enabled: section === "inventory" && canWrite,
  });
  const total = Array.isArray(query.data)
    ? query.data.length
    : (query.data?.total ?? 0);
  function open(row: Row) {
    action.reset();
    if (section === "products" || section === "orders") {
      router.push(`/admin/${section}/${row.id}`);
      return;
    }
    if (resource.fields) setEditor(row);
    else setDetail(row);
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFileError(null);
    try {
      await action.mutateAsync({ path: "media", body: form });
      setEditor(null);
    } catch (cause) {
      setFileError(cause as Error);
    }
  }
  return (
    <>
      <Heading title={resource.label} eyebrow={resource.group}>
        <button className="a-button" onClick={() => void query.refetch()}>
          <RefreshCw size={14} />
          Обновить
        </button>
        {["products", "orders"].includes(section) && canExport && (
          <a
            className="a-button"
            href={`/api/admin/${section}/export.csv?${params}`}
          >
            <Download size={15} />
            Экспорт CSV
          </a>
        )}
        {canWrite &&
          (resource.fields ||
            section === "products" ||
            section === "media") && (
            <button
              className="a-button a-primary"
              onClick={() => {
                action.reset();
                if (section === "products") router.push("/admin/products/new");
                else setEditor({});
              }}
            >
              <Plus size={16} />
              Добавить
            </button>
          )}
      </Heading>
      <div className="a-toolbar">
        {resource.search && (
          <form
            className="a-search"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setSearch(
                String(new FormData(event.currentTarget).get("q") ?? ""),
              );
            }}
          >
            <Search size={16} />
            <input
              name="q"
              defaultValue={search}
              placeholder={
                section === "inventory" ? "Название или SKU…" : "Поиск…"
              }
              aria-label="Поиск"
              maxLength={section === "promotions" ? 40 : 100}
            />
            <button className="a-button a-small">Найти</button>
          </form>
        )}
        {resource.statuses && (
          <select
            aria-label="Фильтр по статусу"
            value={filter}
            onChange={(event) => {
              setPage(1);
              setFilter(event.target.value);
            }}
          >
            <option value="">Все статусы</option>
            {resource.statuses.map((status) => (
              <option key={status} value={status}>
                {statusLabels[status] ?? status}
              </option>
            ))}
          </select>
        )}
        {section === "inventory" && (
          <>
            <select
              aria-label="Наличие"
              value={stock}
              onChange={(event) => {
                setStock(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">Все остатки</option>
              <option value="low">Низкий остаток</option>
              <option value="out">Нет в наличии</option>
            </select>
            <Link className="a-button" href="/admin/inventory/movements">
              История движений
            </Link>
          </>
        )}
        <span className="a-count">{total} записей</span>
      </div>
      <ErrorBox
        error={query.error ?? warehouses.error}
        retry={() => {
          void query.refetch();
          if (section === "inventory" && canWrite) void warehouses.refetch();
        }}
      />
      <ErrorBox
        error={!editor && !deleteTarget && !adjustment ? action.error : null}
      />
      {query.isPending ? (
        <Loading />
      ) : (
        query.isSuccess && (
          <Panel title={resource.label}>
            <Table
              rows={rows}
              columns={resource.columns}
              onOpen={section === "inventory" ? undefined : open}
              actions={
                section === "inventory"
                  ? (row) =>
                      canWrite ? (
                        <button
                          className="a-button a-small"
                          disabled={
                            !warehouses.isSuccess ||
                            (typeof row.warehouseCode === "string" &&
                              !warehouses.data.some(
                                (warehouse) =>
                                  warehouse.code === row.warehouseCode,
                              ))
                          }
                          onClick={() => {
                            action.reset();
                            setAdjustment(row as unknown as Stock);
                          }}
                        >
                          Корректировка
                        </button>
                      ) : null
                  : resource.deletable && canWrite
                    ? (row) => (
                        <>
                          <button
                            className="a-button a-small"
                            onClick={() => open(row)}
                          >
                            Изменить
                          </button>
                          <button
                            className="a-link a-danger"
                            onClick={() => {
                              action.reset();
                              setDeleteTarget(row);
                            }}
                          >
                            Удалить
                          </button>
                        </>
                      )
                    : undefined
              }
            />
          </Panel>
        )
      )}
      {resource.paginated && (
        <div className="a-pagination">
          <span>
            Страница {page} из {Math.max(1, Math.ceil(total / 20))}
          </span>
          <button
            className="a-button"
            disabled={page === 1 || query.isFetching}
            onClick={() => setPage(page - 1)}
          >
            Назад
          </button>
          <button
            className="a-button"
            disabled={page * 20 >= total || query.isFetching}
            onClick={() => setPage(page + 1)}
          >
            Далее
          </button>
        </div>
      )}
      {editor && resource.fields && (
        <Modal
          title={
            editor.id
              ? `${resource.label}: редактирование`
              : `${resource.label}: новая запись`
          }
          close={() => setEditor(null)}
        >
          <FieldsForm
            fields={resource.fields}
            initial={editor}
            edit={!!editor.id}
            busy={action.isPending}
            error={action.error}
            disabled={
              !canWrite || (section === "staff" && editor.id === admin.id)
            }
            onSubmit={(body) => {
              if (section === "staff" && !editor.id) delete body.status;
              action.mutate(
                {
                  path: `${section}${editor.id ? `/${editor.id}` : ""}`,
                  method: editor.id ? "PATCH" : "POST",
                  body,
                },
                { onSuccess: () => setEditor(null) },
              );
            }}
          />
          {section === "staff" && editor.id === admin.id && (
            <p className="a-muted a-panel-body">
              Изменение собственной роли запрещено.
            </p>
          )}
          {section === "staff" && editor.id && canWrite && (
            <div className="a-panel-body">
              <button
                className="a-button"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({
                    path: `staff/${editor.id}/sessions`,
                    method: "DELETE",
                  })
                }
              >
                Отозвать сессии сотрудника
              </button>
              {action.isSuccess && <p role="status">Сессии отозваны.</p>}
            </div>
          )}
        </Modal>
      )}
      {editor && section === "media" && (
        <Modal title="Загрузить изображение" close={() => setEditor(null)}>
          <form className="a-form" onSubmit={upload}>
            <ErrorBox error={fileError} />
            <label className="a-field">
              <span>JPEG, PNG или WebP · до 10 МБ</span>
              <input
                name="file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
              />
            </label>
            <label className="a-field">
              <span>Описание</span>
              <input name="alt" maxLength={250} />
            </label>
            <button className="a-button a-primary" disabled={action.isPending}>
              <Upload size={16} />
              {action.isPending ? "Загрузка…" : "Загрузить"}
            </button>
          </form>
        </Modal>
      )}
      {adjustment && (
        <Modal
          title={`Остаток: ${adjustment.sku}`}
          close={() => setAdjustment(null)}
        >
          <div className="a-panel-body a-muted">
            На складе: {adjustment.onHand} · В резерве: {adjustment.reserved}
          </div>
          <FieldsForm
            fields={[
              {
                key: "onHand",
                label: "Фактический остаток",
                type: "number",
                required: true,
                min: adjustment.reserved,
                initial: adjustment.onHand,
              },
              {
                key: "reason",
                label: "Причина",
                type: "select",
                options: ["inventory_count", "receipt", "adjustment", "damage"],
              },
              {
                key: "comment",
                label: "Комментарий (не менее 3 символов)",
                type: "textarea",
                required: true,
              },
            ]}
            busy={action.isPending}
            error={action.error}
            onSubmit={(body) =>
              action.mutate(
                {
                  path: "inventory/adjustments",
                  body: {
                    adjustments: [
                      {
                        ...body,
                        variantId: adjustment.variantId,
                        ...(adjustment.warehouseCode
                          ? {
                              warehouseId: warehouses.data?.find(
                                (warehouse) =>
                                  warehouse.code === adjustment.warehouseCode,
                              )?.id,
                            }
                          : {}),
                      },
                    ],
                  },
                },
                { onSuccess: () => setAdjustment(null) },
              )
            }
          />
        </Modal>
      )}
      {deleteTarget && (
        <Modal title="Удалить запись?" close={() => setDeleteTarget(null)}>
          <div className="a-form">
            <p>
              {String(
                deleteTarget.name ??
                  deleteTarget.title ??
                  deleteTarget.code ??
                  deleteTarget.id,
              )}
            </p>
            <ErrorBox error={action.error} />
            <div className="a-form-footer">
              <button
                className="a-button"
                onClick={() => setDeleteTarget(null)}
              >
                Отмена
              </button>
              <button
                className="a-button a-danger"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate(
                    { path: `${section}/${deleteTarget.id}`, method: "DELETE" },
                    { onSuccess: () => setDeleteTarget(null) },
                  )
                }
              >
                Удалить
              </button>
            </div>
          </div>
        </Modal>
      )}
      {detail && (
        <RecordDetail
          section={section}
          row={detail}
          close={() => setDetail(null)}
        />
      )}
    </>
  );
}
function RecordDetail({
  section,
  row,
  close,
}: {
  section: string;
  row: Row;
  close: () => void;
}) {
  const fetchDetail = ["customers", "returns"].includes(section);
  const query = useQuery({
    queryKey: ["admin", section, row.id],
    queryFn: () => adminApi<Row>(`${section}/${row.id}`),
    enabled: fetchDetail,
  });
  const data = fetchDetail ? query.data : row;
  const action = useAction();
  const canWrite = useCan(
    section === "customers" ? "customers.manage" : "returns.manage",
  );
  return (
    <Modal
      title={String(row.number ?? row.name ?? row.email ?? "Подробности")}
      close={close}
    >
      <ErrorBox error={query.error} retry={() => void query.refetch()} />
      {fetchDetail && query.isPending ? (
        <Loading />
      ) : (
        data && (
          <div className="a-form">
            <dl className="a-details">
              {Object.entries(data)
                .filter(
                  ([, value]) =>
                    !Array.isArray(value) && typeof value !== "object",
                )
                .map(([key, value]) => (
                  <div key={key}>
                    <dt>
                      {(
                        {
                          firstName: "Имя",
                          lastName: "Фамилия",
                          email: "Email",
                          phone: "Телефон",
                          status: "Статус",
                          createdAt: "Создан",
                          ordersCount: "Количество заказов",
                          customerComment: "Комментарий покупателя",
                          decisionComment: "Решение",
                          reason: "Причина",
                        } as Record<string, string>
                      )[key] ?? key}
                    </dt>
                    <dd>
                      <Cell field={key} value={value} row={data} />
                    </dd>
                  </div>
                ))}
            </dl>
            {section === "customers" && (
              <>
                <Panel title="Заказы и расходы">
                  <p className="a-panel-body">
                    {Number(data.ordersCount ?? 0)} заказов ·{" "}
                    {((data.totalSpent ?? []) as Money[])
                      .map(money)
                      .join(" / ") || "—"}
                  </p>
                </Panel>
                {canWrite && (
                  <FieldsForm
                    fields={
                      data.status === "blocked"
                        ? []
                        : [
                            {
                              key: "reason",
                              label: "Причина блокировки",
                              required: true,
                              type: "textarea",
                            },
                          ]
                    }
                    error={action.error}
                    busy={action.isPending}
                    submitLabel={
                      data.status === "blocked"
                        ? "Разблокировать"
                        : "Заблокировать"
                    }
                    onSubmit={(body) =>
                      action.mutate(
                        {
                          path: `customers/${row.id}/${data.status === "blocked" ? "unblock" : "block"}`,
                          body,
                        },
                        { onSuccess: close },
                      )
                    }
                  />
                )}
              </>
            )}
            {section === "returns" && (
              <>
                <Table
                  rows={(data.items ?? []) as Row[]}
                  columns={[
                    ["name", "Товар"],
                    ["sku", "SKU"],
                    ["quantity", "Количество"],
                    ["condition", "Состояние"],
                  ]}
                />
                {canWrite && <ReturnActions data={data} close={close} />}
              </>
            )}
            {!["returns", "customers"].includes(section) && (
              <pre className="a-json">{JSON.stringify(data, null, 2)}</pre>
            )}
          </div>
        )
      )}
    </Modal>
  );
}
function ReturnActions({ data, close }: { data: Row; close: () => void }) {
  const action = useAction();
  const [mode, setMode] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const canReceive = useCan("inventory.write");
  const canRefund = useCan("refunds.create");
  const choices =
    data.status === "requested"
      ? ["approve", "reject"]
      : data.status === "approved" && canReceive
        ? ["receive"]
        : data.status === "received" && canRefund
          ? ["refund"]
          : [];
  return (
    <>
      <div className="a-form-footer">
        {choices.map((value) => (
          <button
            key={value}
            className="a-button"
            onClick={() => {
              setMode(value);
              action.reset();
            }}
          >
            {
              (
                {
                  approve: "Одобрить",
                  reject: "Отклонить",
                  receive: "Принять товар",
                  refund: "Вернуть средства",
                } as Record<string, string>
              )[value]
            }
          </button>
        ))}
      </div>
      {mode && (
        <FieldsForm
          fields={[
            {
              key: "comment",
              label: "Комментарий",
              type: "textarea",
              required: mode === "reject",
            },
            ...(mode === "receive"
              ? ((data.items ?? []) as Row[]).map((item) => ({
                  key: String(item.id),
                  label: `${item.name}: состояние`,
                  type: "select" as const,
                  options: ["resellable", "damaged"],
                }))
              : []),
          ]}
          busy={action.isPending}
          error={action.error}
          submitLabel="Подтвердить"
          onSubmit={(body) => {
            const payload =
              mode === "receive"
                ? {
                    comment: body.comment,
                    items: ((data.items ?? []) as Row[]).map((item) => ({
                      returnItemId: item.id,
                      condition: body[String(item.id)],
                    })),
                  }
                : body;
            action.mutate(
              {
                path: `returns/${data.id}/${mode}`,
                body: payload,
                idempotencyKey: mode === "refund" ? key : undefined,
              },
              { onSuccess: close },
            );
          }}
        />
      )}
    </>
  );
}
export function SettingsView() {
  const [tab, setTab] = useState("brand");
  const action = useAction();
  const canWrite = useCan("settings.write");
  const canShipping = useCan("settings.read");
  const canPayments = useCan("settings.read");
  const query = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () =>
      adminApi<
        {
          key: string;
          value: Row;
        }[]
      >("settings"),
  });
  const setting = query.data?.find((item) => item.key === tab)?.value ?? {};
  return (
    <>
      <Heading title="Настройки" eyebrow="Управление" />
      <div className="a-settings-layout">
        <nav className="a-settings-nav" aria-label="Разделы настроек">
          {Object.entries(settingLabels).map(([key, label]) => (
            <button
              key={key}
              aria-current={tab === key ? "page" : undefined}
              onClick={() => {
                setTab(key);
                action.reset();
              }}
            >
              {label}
            </button>
          ))}
          {canShipping && <Link href="/admin/shipping-methods">Доставка</Link>}
          {canPayments && <Link href="/admin/payment-methods">Оплата</Link>}
        </nav>
        <div>
          <ErrorBox error={query.error} retry={() => void query.refetch()} />
          {query.isPending ? (
            <Loading />
          ) : (
            query.isSuccess && (
              <Panel title={settingLabels[tab]!}>
                <FieldsForm
                  key={`${tab}-${query.dataUpdatedAt}`}
                  fields={settingFields[tab]!}
                  initial={setting}
                  error={action.error}
                  busy={action.isPending}
                  disabled={!canWrite}
                  onSubmit={(body) =>
                    action.mutate({
                      path: `settings/${tab}`,
                      method: "PUT",
                      body: { ...setting, ...body },
                    })
                  }
                />
                {action.isSuccess && (
                  <p className="a-panel-body a-positive" role="status">
                    Настройки сохранены.
                  </p>
                )}
              </Panel>
            )
          )}
        </div>
      </div>
    </>
  );
}
export function IntegrationsView() {
  const query = useQuery({
    queryKey: ["admin", "integrations"],
    queryFn: () => adminApi<Record<string, unknown>>("integrations"),
  });
  return (
    <>
      <Heading title="Интеграции">
        <button className="a-button" onClick={() => void query.refetch()}>
          <RefreshCw size={15} />
          Обновить
        </button>
      </Heading>
      <ErrorBox error={query.error} retry={() => void query.refetch()} />
      {query.isPending ? (
        <Loading />
      ) : (
        query.data && (
          <div className="a-integrations">
            {Object.entries(query.data).map(([key, value]) => (
              <Panel
                key={key}
                title={
                  (
                    {
                      payments: "Платежи",
                      shipping: "Доставка",
                      fiscalization: "Касса",
                      markingChestnyZnak: "Маркировка",
                      sms: "SMS",
                      email: "Email",
                      storage: "Хранилище",
                    } as Record<string, string>
                  )[key] ?? key
                }
              >
                {(Array.isArray(value) ? value : [value]).map(
                  (
                    item: {
                      code?: string;
                      status: string;
                      note?: string;
                    },
                    index,
                  ) => (
                    <div className="a-integration" key={item.code ?? index}>
                      <div>
                        <strong>{item.code ?? key}</strong>
                        {item.note && <p className="a-muted">{item.note}</p>}
                      </div>
                      <Badge value={item.status} />
                    </div>
                  ),
                )}
              </Panel>
            ))}
          </div>
        )
      )}
    </>
  );
}
export function ReadinessView() {
  const query = useQuery({
    queryKey: ["admin", "readiness"],
    queryFn: () =>
      adminApi<{
        ready: boolean;
        checks: { key: string; ok: boolean; title: string; note: string }[];
      }>("compliance/readiness"),
  });
  return (
    <>
      <Heading title="Готовность магазина" />
      <ErrorBox error={query.error} retry={() => void query.refetch()} />
      {query.isPending ? (
        <Loading />
      ) : (
        query.data && (
          <Panel
            title="Проверка перед запуском"
            extra={<Badge value={query.data.ready ? "ready" : "pending"} />}
          >
            {query.data.checks.map((check) => (
              <div className="a-integration" key={check.key}>
                <div>
                  <strong>{check.title}</strong>
                  {check.note && <p className="a-muted">{check.note}</p>}
                </div>
                <span className={`a-badge ${check.ok ? "a-ok" : "a-bad"}`}>
                  {check.ok ? "Готово" : "Требует внимания"}
                </span>
              </div>
            ))}
          </Panel>
        )
      )}
    </>
  );
}
