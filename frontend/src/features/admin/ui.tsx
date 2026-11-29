"use client";
import {
  createContext,
  useContext,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Inbox, RefreshCw, X } from "lucide-react";
import { adminApi, AdminApiError, date, money, statusLabels } from "./client";
import type { Admin, Row } from "./types";
import type { Field } from "./resources";
export const AdminContext = createContext<Admin | null>(null);
export function useAdmin() {
  return useContext(AdminContext)!;
}
export function useCan(permission?: string) {
  const admin = useAdmin();
  return !!permission && admin.permissions.includes(permission);
}
export function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      path,
      method = "POST",
      body,
      idempotencyKey,
    }: {
      path: string;
      method?: string;
      body?: unknown;
      idempotencyKey?: string;
    }) => adminApi(path, { method, body, idempotencyKey }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin"] }),
  });
}
export function ErrorBox({
  error,
  retry,
}: {
  error: Error | null;
  retry?: () => void;
}) {
  if (!error) return null;
  const api = error instanceof AdminApiError ? error : null;
  return (
    <div className="a-error" role="alert">
      <AlertCircle size={18} />
      <div>
        <strong>{api?.status === 403 ? "Нет доступа" : error.message}</strong>
        {api && Object.keys(api.fieldErrors).length > 0 && (
          <p>
            {Object.entries(api.fieldErrors)
              .map(([key, values]) => `${key}: ${values.join(", ")}`)
              .join(" · ")}
          </p>
        )}
        {api && Object.keys(api.details).length > 0 && (
          <p>{JSON.stringify(api.details)}</p>
        )}
      </div>
      {retry && (
        <button className="a-button" onClick={retry}>
          <RefreshCw size={14} />
          Повторить
        </button>
      )}
    </div>
  );
}
export function Loading() {
  return (
    <div className="a-loading" role="status">
      <RefreshCw size={18} className="a-spin" />
      Загрузка данных…
    </div>
  );
}
export function Empty({ text = "Пока нет записей" }: { text?: string }) {
  return (
    <div className="a-empty">
      <Inbox size={30} />
      <strong>{text}</strong>
      <span>Записи появятся здесь после добавления.</span>
    </div>
  );
}
export function Badge({ value }: { value: unknown }) {
  const text = String(value ?? "—");
  return (
    <span
      className={`a-badge ${["published", "active", "paid", "success", "completed", "ready", "succeeded", "delivered"].includes(text) ? "a-ok" : ["failed", "blocked", "denied", "cancelled", "rejected"].includes(text) ? "a-bad" : ""}`}
    >
      {statusLabels[text] ?? text}
    </span>
  );
}
export function Cell({
  value,
  field,
  row,
}: {
  value: unknown;
  field: string;
  row: Row;
}) {
  if (field === "name" && !value)
    value =
      [row.firstName, row.lastName].filter(Boolean).join(" ") || row.email;
  if (field.endsWith("At")) return date(value);
  if (
    field === "amount" &&
    typeof value === "number" &&
    typeof row.currency === "string"
  )
    return money({ amount: value, currency: row.currency });
  if (field.toLowerCase().includes("status") || field === "result")
    return <Badge value={value} />;
  if (typeof value === "boolean")
    return (
      <span className={value ? "a-positive" : "a-muted"}>
        {value ? "Да" : "Нет"}
      </span>
    );
  if (
    value &&
    typeof value === "object" &&
    "amount" in value &&
    "currency" in value
  )
    return money(
      value as {
        amount: number;
        currency: string;
      },
    );
  if (field === "prices" && Array.isArray(value))
    return (
      value
        .map((p: { amount: number; currency: string }) => money(p))
        .join(" / ") || "—"
    );
  if (Array.isArray(value))
    return <span className="a-wrap">{value.join(", ") || "—"}</span>;
  if (field === "hex" && typeof value === "string")
    return (
      <span className="a-color">
        <i style={{ background: value }} />
        {value}
      </span>
    );
  return value === null || value === undefined || value === ""
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
}
export function Table({
  rows,
  columns,
  onOpen,
  actions,
}: {
  rows: Row[];
  columns: [string, string][];
  onOpen?: (row: Row) => void;
  actions?: (row: Row) => ReactNode;
}) {
  if (!rows.length) return <Empty />;
  return (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead>
          <tr>
            {columns.map(([key, label]) => (
              <th key={key}>{label}</th>
            ))}
            {(onOpen || actions) && (
              <th>
                <span className="sr-only">Действия</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id ?? String(row.inventoryId ?? row.variantId ?? i)}>
              {columns.map(([key], index) => (
                <td key={key}>
                  {onOpen && index === 0 ? (
                    <button className="a-link" onClick={() => onOpen(row)}>
                      <Cell value={row[key]} field={key} row={row} />
                    </button>
                  ) : (
                    <Cell value={row[key]} field={key} row={row} />
                  )}
                </td>
              ))}
              {(onOpen || actions) && (
                <td className="a-row-actions">
                  {actions ? (
                    actions(row)
                  ) : (
                    <button
                      className="a-button a-small"
                      onClick={() => onOpen?.(row)}
                    >
                      Открыть
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Heading({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow?: string;
  children?: ReactNode;
}) {
  return (
    <div className="a-heading">
      <div>
        <div className="a-eyebrow">{eyebrow ?? "Управление магазином"}</div>
        <h1>{title}</h1>
      </div>
      <div className="a-heading-actions">{children}</div>
    </div>
  );
}
export function Panel({
  title,
  children,
  extra,
  id,
}: {
  title: string;
  children: ReactNode;
  extra?: ReactNode;
  id?: string;
}) {
  return (
    <section className={`a-panel ${id ? "a-editor-anchor" : ""}`} id={id}>
      <div className="a-panel-title">
        <h2>{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <dialog
      open
      className="a-modal"
      ref={(element) => {
        if (element && !element.dataset.modal) {
          element.close();
          element.showModal();
          element.dataset.modal = "true";
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="a-modal-title">
        <h2>{title}</h2>
        <button className="a-icon-button" onClick={close} aria-label="Закрыть">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function FieldsForm({
  fields,
  initial = {},
  edit = false,
  busy,
  error,
  onSubmit,
  submitLabel = "Сохранить",
  disabled = false,
}: {
  fields: Field[];
  initial?: Row;
  edit?: boolean;
  busy?: boolean;
  error?: Error | null;
  onSubmit: (body: Row) => void;
  submitLabel?: string;
  disabled?: boolean;
}) {
  const [localError, setLocalError] = useState<Error | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const form = new FormData(event.currentTarget);
    const body: Row = {};
    try {
      for (const field of fields.filter((f) => !(edit && f.createOnly))) {
        const raw = String(form.get(field.key) ?? "");
        if (field.type === "checkbox") body[field.key] = form.has(field.key);
        else if (field.type === "json")
          body[field.key] = raw ? JSON.parse(raw) : (field.initial ?? {});
        else if (field.key === "roles")
          body[field.key] = raw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        else if (field.type === "number" || field.type === "money")
          body[field.key] =
            raw === ""
              ? null
              : field.type === "money"
                ? Math.round(Number(raw) * 100)
                : Number(raw);
        else if (
          raw === "" &&
          !field.required &&
          (field.key === "slug" ||
            field.key.endsWith("Id") ||
            field.key.endsWith("Url") ||
            field.key.startsWith("seo") ||
            initial[field.key] === null)
        )
          body[field.key] = null;
        else body[field.key] = raw;
      }
      onSubmit(body);
    } catch {
      setLocalError(new Error("Проверьте формат JSON в параметрах."));
    }
  }
  return (
    <form onSubmit={submit} className="a-form">
      <ErrorBox error={localError ?? error ?? null} />
      <fieldset disabled={busy || disabled}>
        <div className="a-form-grid">
          {fields
            .filter((f) => !(edit && f.createOnly))
            .map((field) => {
              const value =
                initial[field.key] ??
                field.initial ??
                (field.type === "select" ? field.options?.[0] : "");
              return (
                <label
                  key={field.key}
                  className={
                    field.type === "checkbox"
                      ? "a-check"
                      : field.type === "textarea" || field.type === "json"
                        ? "a-field a-full"
                        : "a-field"
                  }
                >
                  <span>
                    {field.label}
                    {field.required && " *"}
                  </span>
                  {field.type === "checkbox" ? (
                    <input
                      name={field.key}
                      type="checkbox"
                      defaultChecked={!!value}
                    />
                  ) : field.type === "select" ? (
                    <select
                      name={field.key}
                      defaultValue={String(value)}
                      required={field.required}
                    >
                      {field.options?.map((option) => (
                        <option value={option} key={option}>
                          {statusLabels[option] ?? option}
                        </option>
                      ))}
                    </select>
                  ) : field.type === "textarea" || field.type === "json" ? (
                    <textarea
                      name={field.key}
                      rows={field.type === "json" ? 6 : 4}
                      defaultValue={
                        field.type === "json"
                          ? JSON.stringify(
                              value || field.initial || {},
                              null,
                              2,
                            )
                          : String(value)
                      }
                      required={field.required}
                    />
                  ) : (
                    <input
                      name={field.key}
                      type={
                        field.type === "money" || field.type === "number"
                          ? "number"
                          : (field.type ?? "text")
                      }
                      step={
                        field.type === "money"
                          ? "0.01"
                          : field.type === "number"
                            ? "1"
                            : undefined
                      }
                      min={field.min}
                      defaultValue={
                        field.key === "roles" && Array.isArray(value)
                          ? value.join(", ")
                          : field.type === "money" && value !== ""
                            ? Number(value) / 100
                            : String(value)
                      }
                      required={field.required}
                      autoComplete={
                        field.type === "password" ? "new-password" : undefined
                      }
                    />
                  )}
                  {field.help && <small>{field.help}</small>}
                </label>
              );
            })}
        </div>
        {!disabled && (
          <div className="a-form-footer">
            <button className="a-button a-primary" disabled={busy}>
              {busy ? "Сохранение…" : submitLabel}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
