"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { adminApi } from "./client";
import type { Field } from "./resources";
import type { Row } from "./types";
import {
  ErrorBox,
  FieldsForm,
  Heading,
  Loading,
  Panel,
  useAction,
  useCan,
} from "./ui";

/**
 * Примерочная: включение AI, провайдер, лимиты и хранение + агрегированная статистика.
 * Фото покупателей админке не доступны — их нет ни в API, ни здесь.
 */
const fields: Field[] = [
  {
    key: "enabled",
    label: "AI-примерка включена",
    type: "checkbox",
    help: "Сборка образов работает всегда",
  },
  {
    key: "provider",
    label: "Провайдер",
    type: "select",
    options: ["mock", "fashn"],
    help: "mock — только для разработки",
  },
  {
    key: "fashnModel",
    label: "Модель FASHN",
    type: "select",
    options: ["tryon-v1.6", "tryon-max"],
    help: "v1.6 — 1 кредит; Max — 1–5 кредитов",
  },
  {
    key: "fashnMode",
    label: "Режим",
    type: "select",
    options: ["performance", "balanced", "quality"],
  },
  {
    key: "fashnMaxResolution",
    label: "Разрешение (только tryon-max)",
    type: "select",
    options: ["1k", "2k", "4k"],
  },
  {
    key: "dailyTryOnLimit",
    label: "Примерок на покупателя за 24 ч",
    type: "number",
    min: 0,
  },
  {
    key: "dailyIpLimit",
    label: "Примерок с одного IP за 24 ч",
    type: "number",
    min: 0,
  },
  {
    key: "globalDailyLimit",
    label: "Потолок примерок в сутки (расходы)",
    type: "number",
    min: 0,
  },
  {
    key: "maxConcurrentJobs",
    label: "Одновременных задач",
    type: "number",
    min: 1,
    help: "FASHN по умолчанию: 6",
  },
  {
    key: "maxUploadBytes",
    label: "Макс. размер фото, байт",
    type: "number",
    min: 262144,
  },
  {
    key: "retentionDays",
    label: "Хранить фото и результаты, дней",
    type: "number",
    min: 1,
  },
  {
    key: "consentVersion",
    label: "Версия текста согласия",
    help: "Новая версия требует повторного согласия",
  },
  {
    key: "allowedCategories",
    label: "Категории для AI-примерки",
    type: "json",
    help: '["tops","bottoms","outerwear","sets"] — sets (костюмы) отправляются как category=auto',
  },
  { key: "productTypeRoles", label: "Тип товара → роль", type: "json" },
  {
    key: "categoryRoles",
    label: "Категория → роль (если тип не задан)",
    type: "json",
  },
];

type Stats = {
  days: number;
  jobsTotal: number;
  byStatus: Record<string, number>;
  byError: Record<string, number>;
  byRole: Record<string, number>;
  successRate: number | null;
  avgDurationSeconds: number | null;
  creditsUsed: number;
  uniqueUsers: number;
  looksCreated: number;
  usersWithLooks: number;
  tryOnUsersOrdered: number;
  conversionRate: number | null;
  providerConfigured: boolean;
  activeJobs: number;
};

const percent = (value: number | null) =>
  value === null ? "—" : `${Math.round(value * 1000) / 10}%`;
const list = (record: Record<string, number>) =>
  Object.entries(record)
    .map(([key, value]) => `${key}: ${value}`)
    .join(" · ") || "—";

export function VirtualWardrobeView() {
  const [days, setDays] = useState(30);
  const action = useAction();
  const canWrite = useCan("settings.write");
  const canStats = useCan("analytics.read");
  const settings = useQuery({
    queryKey: ["admin", "virtual-wardrobe", "settings"],
    queryFn: () => adminApi<Row>("virtual-wardrobe/settings"),
  });
  const stats = useQuery({
    queryKey: ["admin", "virtual-wardrobe", "stats", days],
    queryFn: () => adminApi<Stats>(`virtual-wardrobe/stats?days=${days}`),
    enabled: canStats,
  });
  const value = settings.data ?? {};
  return (
    <>
      <Heading title="Виртуальная примерочная" eyebrow="Маркетинг">
        <button
          className="a-button"
          onClick={() => void stats.refetch()}
          disabled={!canStats}
        >
          <RefreshCw size={15} />
          Обновить
        </button>
      </Heading>
      {canStats ? (
        <Panel
          title="Использование"
          extra={
            <select
              aria-label="Период"
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d} дней
                </option>
              ))}
            </select>
          }
        >
          <ErrorBox error={stats.error} retry={() => void stats.refetch()} />
          {stats.isPending ? (
            <Loading />
          ) : stats.data ? (
            <div className="a-kpis">
              {[
                {
                  label: "Примерок",
                  value: String(stats.data.jobsTotal),
                  note: list(stats.data.byStatus),
                },
                {
                  label: "Успешных",
                  value: percent(stats.data.successRate),
                  note: `Среднее время: ${stats.data.avgDurationSeconds ?? "—"} с`,
                },
                {
                  label: "Кредиты FASHN",
                  value: String(stats.data.creditsUsed),
                  note: stats.data.providerConfigured
                    ? "Ключ подключён"
                    : "Ключ FASHN не задан",
                },
                {
                  label: "Покупателей",
                  value: String(stats.data.uniqueUsers),
                  note: `Активных задач: ${stats.data.activeJobs}`,
                },
                {
                  label: "Сохранено образов",
                  value: String(stats.data.looksCreated),
                  note: `Покупателей: ${stats.data.usersWithLooks}`,
                },
                {
                  label: "Конверсия в заказ",
                  value: percent(stats.data.conversionRate),
                  note: `${stats.data.tryOnUsersOrdered} заказали примеренный вариант`,
                },
                {
                  label: "Ошибки",
                  value: String(
                    Object.values(stats.data.byError).reduce(
                      (a, b) => a + b,
                      0,
                    ),
                  ),
                  note: list(stats.data.byError),
                },
                {
                  label: "По ролям",
                  value: String(Object.keys(stats.data.byRole).length),
                  note: list(stats.data.byRole),
                },
              ].map((kpi) => (
                <div className="a-kpi" key={kpi.label}>
                  <span>{kpi.label}</span>
                  <strong>{kpi.value}</strong>
                  <small>{kpi.note}</small>
                </div>
              ))}
            </div>
          ) : null}
        </Panel>
      ) : null}
      <Panel title="Настройки">
        <ErrorBox
          error={settings.error}
          retry={() => void settings.refetch()}
        />
        {settings.isPending ? (
          <Loading />
        ) : settings.data ? (
          <>
            <p className="a-panel-body a-muted">
              Ключ FASHN:{" "}
              {value.providerConfigured
                ? "задан на сервере"
                : "не задан (FASHN_API_KEY)"}{" "}
              · Приватное хранилище:{" "}
              {value.storageConfigured
                ? "настроено"
                : "не настроено (S3_PRIVATE_BUCKET)"}
              . Перед включением для покупателей из РФ проверьте с юристом
              152-ФЗ, трансграничную передачу и локализацию данных.
            </p>
            <FieldsForm
              key={settings.dataUpdatedAt}
              fields={fields}
              initial={value}
              error={action.error}
              busy={action.isPending}
              disabled={!canWrite}
              onSubmit={(body) =>
                action.mutate({
                  path: "virtual-wardrobe/settings",
                  method: "PUT",
                  body: { ...value, ...body },
                })
              }
            />
            {action.isSuccess && (
              <p className="a-panel-body a-positive" role="status">
                Настройки сохранены.
              </p>
            )}
          </>
        ) : null}
      </Panel>
    </>
  );
}
