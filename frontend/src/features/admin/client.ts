export class AdminApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fieldErrors: Record<string, string[]> = {},
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
/** Taxonomies return arrays; dictionary CRUD endpoints return paginated results. */
export async function adminOptions<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await adminApi<T[] | { items: T[]; total: number }>(
      `${path}?page=${page}&page_size=200`,
    );
    if (Array.isArray(result)) return result;
    items.push(...result.items);
    if (!result.items.length || items.length >= result.total) return items;
  }
}
export async function adminApi<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
  } = {},
): Promise<T> {
  const multipart = options.body instanceof FormData;
  const response = await fetch(`/api/admin/${path}`, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "X-SKOS-Admin": "1",
      ...(!multipart && options.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.idempotencyKey
        ? { "Idempotency-Key": options.idempotencyKey }
        : {}),
    },
    body:
      options.body === undefined
        ? undefined
        : multipart
          ? (options.body as FormData)
          : JSON.stringify(options.body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      response.status === 401 &&
      path !== "me" &&
      (!path.startsWith("auth/") || path === "auth/logout")
    )
      window.dispatchEvent(new Event("admin:expired"));
    throw new AdminApiError(
      data?.error?.message ??
        "Не удалось выполнить запрос. Попробуйте ещё раз.",
      response.status,
      data?.error?.fieldErrors,
      data?.error?.details,
    );
  }
  return data as T;
}
export function money(
  value:
    | {
        amount: number;
        currency: string;
      }
    | undefined
    | null,
) {
  return value
    ? new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: value.currency,
        maximumFractionDigits: 2,
      }).format(value.amount / 100)
    : "—";
}
export function date(value: unknown) {
  return typeof value === "string" && value
    ? new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
}
export const statusLabels: Record<string, string> = {
  draft: "Черновик",
  published: "Опубликован",
  hidden: "Скрыт",
  archived: "Архив",
  active: "Активен",
  blocked: "Заблокирован",
  disabled: "Отключён",
  pending_confirmation: "Новый",
  awaiting_payment: "Ожидает оплаты",
  confirmed: "Подтверждён",
  paid: "Оплачен",
  unpaid: "Не оплачен",
  processing: "В сборке",
  packed: "Упакован",
  shipped: "Отправлен",
  delivered: "Доставлен",
  completed: "Завершён",
  cancelled: "Отменён",
  failed: "Ошибка",
  requested: "Заявка",
  approved: "Одобрен",
  rejected: "Отклонён",
  received: "Получен",
  refunded: "Возвращены средства",
  partially_refunded: "Частичный возврат",
  success: "Успешно",
  denied: "Отказ",
  not_connected: "Не подключено",
  not_configured: "Не настроено",
  ready: "Готово",
  requires_sandbox_verification: "Требует проверки",
  pending: "Ожидание",
  succeeded: "Успешно",
  placeholder: "Заготовка",
};
