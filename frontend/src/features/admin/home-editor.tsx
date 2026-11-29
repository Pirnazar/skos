"use client";
/* eslint-disable @next/next/no-img-element -- Editor previews use original and thumbnail URLs from the media API. */
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Eye,
  EyeOff,
  ImageIcon,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
  Upload,
  Home,
  LayoutGrid,
  ShoppingBag,
  Layers,
  Megaphone,
  FileText,
} from "lucide-react";
import { adminApi, adminOptions } from "./client";
import type { Page, Price, Row } from "./types";
import {
  ErrorBox,
  Heading,
  Loading,
  Modal,
  Panel,
  useAction,
  useCan,
} from "./ui";
import { HomeBlockPreview } from "./home-preview";

const blockTypes = {
  hero: ["Главный баннер", Home],
  categories: ["Категории", LayoutGrid],
  product_carousel: ["Товары", ShoppingBag],
  featured_collection: ["Коллекция", Layers],
  promo: ["Промо-блок", Megaphone],
  about: ["О бренде", FileText],
  text: ["Текстовый блок", FileText],
} as const;
type BlockType = keyof typeof blockTypes;
type Block = {
  id: string;
  type: BlockType;
  title: string;
  subtitle: string;
  imageId: string | null;
  settings: Record<string, unknown>;
  sortOrder: number;
  isPublished: boolean;
  banner?: boolean;
  ctaLabel?: string | null;
  linkUrl?: string | null;
  placement?: string;
};
type Media = {
  id: string;
  url: string;
  thumbUrl: string;
  alt: string;
  originalFilename: string;
};
type ProductPreview = Row & {
  id: string;
  name: string;
  imageUrl: string | null;
  price: Price | null;
};
const clone = (block: Block) => structuredClone(block);

export function HomeEditor() {
  const canWrite = useCan("content.write"),
    canMedia = useCan("media.write"),
    canCatalog = useCan("catalog.read");
  const action = useAction();
  const [draft, setDraft] = useState<Block | null>(null),
    [base, setBase] = useState("");
  const [mobilePreview, setMobilePreview] = useState(false),
    [picker, setPicker] = useState(false),
    [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<Block | null>(null),
    [pendingPick, setPendingPick] = useState<Block | null>(null),
    [dragging, setDragging] = useState<string | null>(null);
  const [notice, setNotice] = useState(""),
    [localError, setLocalError] = useState<Error | null>(null);
  const blocks = useQuery<Block[]>({
    queryKey: ["admin", "home-editor"],
    queryFn: async () => {
      const [items, banners] = await Promise.all([
        adminOptions<Block>("home-blocks"),
        adminOptions<Block>("banners"),
      ]);
      return [
        ...banners
          .filter((banner) => banner.placement === "home_hero")
          .map((banner) => ({
            ...banner,
            type: "hero" as const,
            settings: {},
            banner: true,
          })),
        ...items.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
        ),
        ...banners
          .filter((banner) => banner.placement === "home_promo")
          .map((banner) => ({
            ...banner,
            type: "promo" as const,
            settings: {},
            banner: true,
          })),
      ];
    },
  });
  const media = useQuery({
    queryKey: ["admin", "home-media"],
    queryFn: () => adminOptions<Media>("media"),
  });
  const dictionaries = useQuery({
    queryKey: ["admin", "home-dictionaries"],
    enabled: canCatalog,
    queryFn: async () => ({
      categories: await adminOptions<Row>("categories"),
      collections: await adminOptions<Row>("collections"),
    }),
  });
  const source = String(draft?.settings.source ?? "popular");
  const productParams = new URLSearchParams({
    status: "published",
    page_size: String(
      Math.min(24, Math.max(1, Number(draft?.settings.limit) || 8)),
    ),
    sort: source === "new" ? "created" : "popularity",
  });
  if (source === "new") productParams.set("is_new", "true");
  if (source === "featured") productParams.set("is_featured", "true");
  if (source === "bestseller") productParams.set("is_bestseller", "true");
  for (const key of ["category", "collection"] as const) {
    const dict =
      dictionaries.data?.[key === "category" ? "categories" : "collections"];
    const row = dict?.find((row) => row.slug === draft?.settings[key]);
    if (source === key && row) productParams.set(`${key}_id`, String(row.id));
  }
  const products = useQuery({
    queryKey: ["admin", "home-preview-products", productParams.toString()],
    enabled:
      canCatalog &&
      !!draft &&
      ["product_carousel", "featured_collection"].includes(draft.type),
    queryFn: () => adminApi<Page<ProductPreview>>(`products?${productParams}`),
  });
  const rows = blocks.data ?? [],
    current = draft ?? rows[0] ?? null;
  const dirty = !!draft && JSON.stringify(draft) !== base;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function pick(block: Block) {
    if (dirty) {
      setPendingPick(block);
      return;
    }
    choose(block);
  }
  function choose(block: Block) {
    setDraft(clone(block));
    setBase(JSON.stringify(block));
    setNotice("");
    setLocalError(null);
    action.reset();
  }
  function update(patch: Partial<Block>) {
    if (!current) return;
    if (!draft) setBase(JSON.stringify(current));
    setDraft({ ...clone(current), ...patch });
    setNotice("");
  }
  function setting(key: string, value: unknown) {
    if (current) update({ settings: { ...current.settings, [key]: value } });
  }
  function image(block: Block) {
    return media.data?.find((file) => file.id === block.imageId);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    const { id, banner, ...values } = current;
    const body = banner
      ? {
          title: values.title,
          subtitle: values.subtitle,
          imageId: values.imageId,
          ctaLabel: values.ctaLabel || null,
          linkUrl: values.linkUrl || null,
          isPublished: values.isPublished,
        }
      : {
          type: values.type,
          title: values.title,
          subtitle: values.subtitle,
          imageId: values.imageId,
          settings: values.settings,
          isPublished: values.isPublished,
          ...(id === "new" ? { sortOrder: values.sortOrder } : {}),
        };
    try {
      const result = (await action.mutateAsync({
        path: `${banner ? "banners" : "home-blocks"}${id === "new" ? "" : `/${id}`}`,
        method: id === "new" ? "POST" : "PATCH",
        body,
      })) as Block;
      const next = {
        ...result,
        type: banner ? current.type : result.type,
        settings: result.settings ?? {},
        banner: !!banner,
      };
      setDraft(next);
      setBase(JSON.stringify(next));
      setNotice(
        next.isPublished
          ? "Блок сохранён и опубликован на сайте."
          : "Черновик блока сохранён. На сайте он скрыт.",
      );
    } catch {
      /* ErrorBox displays server errors. */
    }
  }
  async function reorder(id: string, target: string) {
    const movable = rows.filter((row) => !row.banner);
    const from = movable.findIndex((row) => row.id === id),
      to = movable.findIndex((row) => row.id === target);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...movable];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    try {
      await action.mutateAsync({
        path: "home-blocks/order",
        method: "PUT",
        body: { ids: next.map((row) => row.id) },
      });
      setNotice("Порядок блоков сохранён.");
    } catch {
      /* Selection and existing order remain available after failure. */
    }
  }
  async function upload(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    setLocalError(null);
    if (file.size > 10 * 1024 * 1024) {
      setLocalError(new Error("Максимальный размер изображения — 10 МБ."));
      return;
    }
    const body = new FormData();
    body.set("file", file);
    body.set("folder", "content");
    body.set("alt", current?.title ?? "");
    try {
      const result = (await action.mutateAsync({
        path: "media",
        body,
      })) as Media;
      update({ imageId: result.id });
      setPicker(false);
    } catch {
      /* ErrorBox displays the upload error. */
    }
  }
  const preview = current;
  return (
    <>
      <Heading title="Главная страница" eyebrow="Контент сайта">
        <Link className="a-button" href="/ru" target="_blank">
          Открыть сайт
          <ArrowUpRight size={15} />
        </Link>
        {canWrite && (
          <button
            className="a-button a-primary"
            onClick={() => setAdding(true)}
          >
            <Plus size={16} />
            Добавить блок
          </button>
        )}
      </Heading>
      <p className="a-home-lead">
        Блоки, порядок и видимость главной страницы. Изменения опубликованного
        блока появляются на сайте после сохранения.
      </p>
      <ErrorBox
        error={
          blocks.error ??
          media.error ??
          dictionaries.error ??
          localError ??
          action.error
        }
        retry={() => {
          void blocks.refetch();
          void media.refetch();
          if (canCatalog) void dictionaries.refetch();
        }}
      />
      {notice && (
        <div className="a-home-notice" role="status">
          {notice}
        </div>
      )}
      {blocks.isPending ? (
        <Loading />
      ) : (
        blocks.isSuccess && (
          <div className="a-home-editor">
            <Panel title={`Блоки · ${rows.length}`}>
              <div className="a-home-block-list">
                {rows.map((block, blockIndex) => {
                  const movable = rows.filter((row) => !row.banner);
                  const index = movable.findIndex((row) => row.id === block.id);
                  return (
                    <div
                      key={block.id}
                      className={`a-home-block ${current?.id === block.id ? "a-home-block-selected" : ""}`}
                      draggable={canWrite && !block.banner && !action.isPending}
                      onDragStart={() => setDragging(block.id)}
                      onDragEnd={() => setDragging(null)}
                      onDragOver={(event) => {
                        if (!block.banner) event.preventDefault();
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (dragging) void reorder(dragging, block.id);
                        setDragging(null);
                      }}
                    >
                      <button
                        className="a-home-block-pick"
                        onClick={() => pick(block)}
                        aria-pressed={current?.id === block.id}
                      >
                        <span className="a-home-block-index">
                          {String(blockIndex + 1).padStart(2, "0")}
                        </span>
                        <span>
                          <strong>
                            {block.title || blockTypes[block.type][0]}
                          </strong>
                          <small>
                            {blockTypes[block.type][0]}
                            {block.banner ? " · баннер" : ""}
                          </small>
                        </span>
                        {block.isPublished ? (
                          <Eye size={15} />
                        ) : (
                          <EyeOff size={15} />
                        )}
                      </button>
                      {canWrite && !block.banner && (
                        <div className="a-home-block-actions">
                          <button
                            className="a-icon-button"
                            aria-label={`Поднять ${block.title}`}
                            disabled={index === 0 || action.isPending}
                            onClick={() =>
                              void reorder(block.id, movable[index - 1]!.id)
                            }
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            className="a-icon-button"
                            aria-label={`Опустить ${block.title}`}
                            disabled={
                              index === movable.length - 1 || action.isPending
                            }
                            onClick={() =>
                              void reorder(block.id, movable[index + 1]!.id)
                            }
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            className="a-icon-button a-danger"
                            aria-label={`Удалить ${block.title}`}
                            onClick={() => setRemove(block)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {!rows.length && (
                  <p className="a-panel-body a-muted">
                    Добавьте первый блок главной страницы.
                  </p>
                )}
              </div>
            </Panel>
            {current && (
              <Panel title="Настройки блока">
                <form className="a-form a-home-form" onSubmit={save}>
                  <fieldset disabled={!canWrite || action.isPending}>
                    <label className="a-field">
                      <span>Заголовок</span>
                      <input
                        value={current.title}
                        onChange={(event) =>
                          update({ title: event.target.value })
                        }
                        maxLength={200}
                        required={!!current.banner}
                      />
                    </label>
                    <label className="a-field">
                      <span>
                        {current.type === "text" || current.type === "about"
                          ? "Текст"
                          : "Подзаголовок"}
                      </span>
                      <textarea
                        rows={4}
                        value={current.subtitle}
                        onChange={(event) =>
                          update({ subtitle: event.target.value })
                        }
                        maxLength={current.banner ? 400 : 500}
                      />
                    </label>
                    {["hero", "promo", "about", "text"].includes(
                      current.type,
                    ) && (
                      <>
                        <label className="a-field">
                          <span>Текст кнопки</span>
                          <input
                            value={
                              current.banner
                                ? (current.ctaLabel ?? "")
                                : String(current.settings.ctaLabel ?? "")
                            }
                            maxLength={60}
                            onChange={(event) =>
                              current.banner
                                ? update({ ctaLabel: event.target.value })
                                : setting("ctaLabel", event.target.value)
                            }
                          />
                        </label>
                        <label className="a-field">
                          <span>Ссылка кнопки</span>
                          <input
                            value={
                              current.banner
                                ? (current.linkUrl ?? "")
                                : String(current.settings.linkUrl ?? "")
                            }
                            placeholder="/catalog"
                            maxLength={500}
                            onChange={(event) =>
                              current.banner
                                ? update({ linkUrl: event.target.value })
                                : setting("linkUrl", event.target.value)
                            }
                          />
                        </label>
                      </>
                    )}
                    {["hero", "promo", "about", "featured_collection"].includes(
                      current.type,
                    ) && (
                      <div className="a-field">
                        <span>Изображение</span>
                        <button
                          type="button"
                          className="a-home-image-picker"
                          onClick={() => setPicker(true)}
                          aria-label="Выбрать изображение"
                        >
                          {image(current) ? (
                            <img
                              src={
                                image(current)!.thumbUrl || image(current)!.url
                              }
                              alt={image(current)!.alt}
                            />
                          ) : (
                            <ImageIcon size={24} />
                          )}
                          <span>Выбрать из медиатеки</span>
                        </button>
                        {current.imageId && (
                          <button
                            type="button"
                            className="a-link a-danger"
                            onClick={() => update({ imageId: null })}
                          >
                            Убрать изображение
                          </button>
                        )}
                      </div>
                    )}
                    {["product_carousel", "featured_collection"].includes(
                      current.type,
                    ) && (
                      <>
                        <label className="a-field">
                          <span>Источник товаров</span>
                          <select
                            value={String(current.settings.source ?? "popular")}
                            onChange={(event) =>
                              setting("source", event.target.value)
                            }
                          >
                            {[
                              ["new", "Новинки"],
                              ["popular", "Популярные"],
                              ["bestseller", "Бестселлеры"],
                              ["featured", "Рекомендуемые"],
                              ["collection", "Коллекция"],
                              ["category", "Категория"],
                            ].map(([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {["collection", "category"].includes(
                          String(current.settings.source),
                        ) && (
                          <label className="a-field">
                            <span>
                              {current.settings.source === "collection"
                                ? "Коллекция"
                                : "Категория"}
                            </span>
                            <select
                              value={String(
                                current.settings[
                                  String(current.settings.source)
                                ] ?? "",
                              )}
                              onChange={(event) =>
                                setting(
                                  String(current.settings.source),
                                  event.target.value,
                                )
                              }
                              required
                            >
                              <option value="">Выберите…</option>
                              {dictionaries.data?.[
                                current.settings.source === "collection"
                                  ? "collections"
                                  : "categories"
                              ].map((row) => (
                                <option
                                  key={String(row.id)}
                                  value={String(row.slug)}
                                >
                                  {String(row.name)}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label className="a-field">
                          <span>Сколько товаров</span>
                          <input
                            type="number"
                            min={1}
                            max={24}
                            value={Number(current.settings.limit) || 8}
                            onChange={(event) =>
                              setting("limit", Number(event.target.value))
                            }
                          />
                        </label>
                      </>
                    )}
                    {current.type === "categories" && (
                      <div className="a-field">
                        <span>Категории · пустой выбор показывает все</span>
                        {dictionaries.data?.categories.map((row) => {
                          const slugs = Array.isArray(current.settings.slugs)
                            ? (current.settings.slugs as string[])
                            : [];
                          const slug = String(row.slug);
                          return (
                            <label className="a-check" key={String(row.id)}>
                              <span>{String(row.name)}</span>
                              <input
                                type="checkbox"
                                checked={slugs.includes(slug)}
                                onChange={(event) =>
                                  setting(
                                    "slugs",
                                    event.target.checked
                                      ? [...slugs, slug]
                                      : slugs.filter((value) => value !== slug),
                                  )
                                }
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                    <label className="a-check">
                      <span>Показывать блок на сайте</span>
                      <input
                        type="checkbox"
                        checked={current.isPublished}
                        onChange={(event) =>
                          update({ isPublished: event.target.checked })
                        }
                      />
                    </label>
                    <div className="a-form-footer">
                      <button
                        type="button"
                        className="a-button"
                        disabled={!dirty}
                        onClick={() => {
                          const original = rows.find(
                            (row) => row.id === current.id,
                          );
                          if (original) choose(original);
                          else {
                            setDraft(null);
                            setBase("");
                          }
                        }}
                      >
                        Отменить
                      </button>
                      <button
                        className="a-button a-primary"
                        disabled={action.isPending}
                      >
                        {action.isPending ? "Сохранение…" : "Сохранить блок"}
                      </button>
                    </div>
                  </fieldset>
                </form>
              </Panel>
            )}
            {preview && (
              <Panel
                title="Предпросмотр страницы"
                extra={
                  <div className="a-segment">
                    <button
                      aria-label="Предпросмотр на компьютере"
                      aria-pressed={!mobilePreview}
                      onClick={() => setMobilePreview(false)}
                    >
                      <Monitor size={15} />
                    </button>
                    <button
                      aria-label="Предпросмотр на телефоне"
                      aria-pressed={mobilePreview}
                      onClick={() => setMobilePreview(true)}
                    >
                      <Smartphone size={15} />
                    </button>
                  </div>
                }
              >
                <div
                  className={`a-home-preview ${mobilePreview ? "a-home-preview-mobile" : ""}`}
                >
                  <div className="a-home-preview-site-bar">
                    <strong>SKOS</strong>
                    <span>Поиск · Каталог</span>
                  </div>
                  {rows
                    .concat(current?.id === "new" ? [current] : [])
                    .map((block) =>
                      current && block.id === current.id ? current : block,
                    )
                    .filter(
                      (block) => block.isPublished || block.id === current?.id,
                    )
                    .map((block) => (
                      <HomeBlockPreview
                        key={block.id}
                        block={block}
                        media={media.data ?? []}
                        categories={dictionaries.data?.categories ?? []}
                        collections={dictionaries.data?.collections ?? []}
                        mobile={mobilePreview}
                        preloaded={
                          block.id === current?.id
                            ? products.data?.items
                            : undefined
                        }
                      />
                    ))}
                  <p className="a-home-preview-caption">
                    {dirty
                      ? "Несохранённые изменения"
                      : preview.isPublished
                        ? "Опубликовано"
                        : "Черновик · скрыт на сайте"}
                  </p>
                </div>
              </Panel>
            )}
          </div>
        )
      )}
      {adding && (
        <Modal title="Добавить блок" close={() => setAdding(false)}>
          <div className="a-home-type-grid">
            {Object.entries(blockTypes).map(([type, [label, Icon]]) => (
              <button
                className="a-button"
                key={type}
                onClick={() => {
                  setAdding(false);
                  const block: Block = {
                    id: "new",
                    type: type as BlockType,
                    title: label,
                    subtitle: "",
                    imageId: null,
                    settings:
                      type === "product_carousel"
                        ? { source: "new", limit: 8 }
                        : {},
                    sortOrder:
                      Math.max(
                        -1,
                        ...rows
                          .filter((row) => !row.banner)
                          .map((row) => row.sortOrder),
                      ) + 1,
                    isPublished: false,
                  };
                  pick(block);
                }}
              >
                <Icon size={20} />
                {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {picker && (
        <Modal title="Выбрать изображение" close={() => setPicker(false)}>
          <div className="a-form">
            {canMedia && (
              <label className="a-button">
                <Upload size={16} />
                Загрузить изображение
                <input
                  className="sr-only"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => void upload(event)}
                />
              </label>
            )}
            <ErrorBox error={localError ?? action.error} />
            <div className="a-home-media-grid">
              {media.data?.map((file) => (
                <button
                  type="button"
                  key={file.id}
                  aria-label={`Выбрать ${file.alt || file.originalFilename}`}
                  aria-pressed={current?.imageId === file.id}
                  onClick={() => {
                    update({ imageId: file.id });
                    setPicker(false);
                  }}
                >
                  <img src={file.thumbUrl || file.url} alt={file.alt} />
                </button>
              ))}
            </div>
            {media.isPending && <Loading />}
          </div>
        </Modal>
      )}
      {remove && (
        <Modal title="Удалить блок?" close={() => setRemove(null)}>
          <div className="a-form">
            <p>Блок «{remove.title}» будет удалён с главной страницы.</p>
            <button
              className="a-button a-danger"
              disabled={action.isPending}
              onClick={async () => {
                try {
                  await action.mutateAsync({
                    path: `home-blocks/${remove.id}`,
                    method: "DELETE",
                  });
                  if (current?.id === remove.id) {
                    setDraft(null);
                    setBase("");
                  }
                  setRemove(null);
                } catch {
                  /* ErrorBox remains visible. */
                }
              }}
            >
              Удалить блок
            </button>
            <ErrorBox error={action.error} />
          </div>
        </Modal>
      )}
      {pendingPick && (
        <Modal
          title="Несохранённые изменения"
          close={() => setPendingPick(null)}
        >
          <div className="a-form">
            <p>Перейти к другому блоку без сохранения?</p>
            <div className="a-form-footer">
              <button className="a-button" onClick={() => setPendingPick(null)}>
                Остаться
              </button>
              <button
                className="a-button a-primary"
                onClick={() => {
                  choose(pendingPick);
                  setPendingPick(null);
                }}
              >
                Перейти без сохранения
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
