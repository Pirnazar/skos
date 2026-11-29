"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ImagePlus, Plus, RefreshCw, Trash2 } from "lucide-react";
import { adminApi, adminOptions, date, money, statusLabels } from "./client";
import type { Field } from "./resources";
import type { Order, Product, Row } from "./types";
import {
  Badge,
  ErrorBox,
  FieldsForm,
  Heading,
  Loading,
  Modal,
  Panel,
  Table,
  useAction,
  useCan,
} from "./ui";
export function ProductEditor({ id }: { id: string }) {
  const router = useRouter();
  const isNew = id === "new";
  const canWrite = useCan("catalog.write"),
    canPublish = useCan("catalog.publish"),
    hasMedia = useCan("media.write");
  const canMedia = hasMedia && canWrite;
  const action = useAction();
  const [modal, setModal] = useState("");
  const [deleteImage, setDeleteImage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<Error | null>(null);
  const product = useQuery({
    queryKey: ["admin", "product", id],
    queryFn: () => adminApi<Product>(`products/${id}`),
    enabled: !isNew,
  });
  const dictionaries = useQuery({
    queryKey: ["admin", "product-dictionaries"],
    queryFn: async () => {
      const [categories, colors, sizes, materials, types, collections] =
        await Promise.all(
          [
            "categories",
            "colors",
            "sizes",
            "materials",
            "product-types",
            "collections",
          ].map((path) => adminOptions<Row>(path)),
        );
      return {
        categories: categories!,
        colors: colors!,
        sizes: sizes!,
        materials: materials!,
        types: types!,
        collections: collections!,
      };
    },
  });
  const data = product.data;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const form = new FormData(event.currentTarget);
    const body: Row = {};
    for (const key of [
      "name",
      "shortDescription",
      "sku",
      "description",
      "categoryId",
      "composition",
      "care",
      "seoTitle",
      "seoDescription",
    ])
      body[key] = String(form.get(key) ?? "");
    const slug = String(form.get("slug") ?? "").trim();
    if (slug) body.slug = slug;
    body.collectionIds = form.getAll("collectionIds");
    for (const key of ["fit", "countryOfOrigin"])
      body[key] = form.get(key) || null;
    for (const key of ["materialCode", "productTypeCode"])
      body[key] = form.get(key) || null;
    for (const key of ["isNew", "isFeatured", "isBestseller"])
      body[key] = form.has(key);
    if (isNew) {
      const price = String(form.get("price") ?? "");
      body.prices = price
        ? [
            {
              currency: form.get("currency"),
              amount: Math.round(Number(price) * 100),
            },
          ]
        : [];
      const colorCode = String(form.get("colorCode") ?? ""),
        sizeCode = String(form.get("sizeCode") ?? "");
      if (Boolean(colorCode) !== Boolean(sizeCode)) {
        setLocalError(
          new Error("Выберите цвет и размер для первого варианта."),
        );
        return;
      }
      body.variants =
        colorCode && sizeCode
          ? [
              {
                colorCode,
                sizeCode,
                initialStock: Number(form.get("initialStock") ?? 0),
              },
            ]
          : [];
    }
    try {
      const result = (await action.mutateAsync({
        path: `products${isNew ? "" : `/${id}`}`,
        method: isNew ? "POST" : "PATCH",
        body,
      })) as Product;
      if (isNew) router.replace(`/admin/products/${result.id}`);
    } catch (cause) {
      setLocalError(cause as Error);
    }
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLocalError(null);
    const file = form.get("file");
    if (file instanceof File && file.size > 10 * 1024 * 1024) {
      setLocalError(new Error("Максимальный размер изображения — 10 МБ."));
      return;
    }
    const alt = String(form.get("alt") ?? "");
    const payload = new FormData();
    payload.set("file", file!);
    payload.set("alt", alt);
    payload.set("is_primary", String(!data?.images.length));
    try {
      await action.mutateAsync({
        path: `products/${id}/images`,
        body: payload,
      });
      setModal("");
    } catch (cause) {
      setLocalError(cause as Error);
    }
  }
  const selectField = (
    key: string,
    label: string,
    rows: Row[],
    value?: string | null,
    required = false,
    useCode = false,
  ) => (
    <label className="a-field">
      <span>
        {label}
        {required && " *"}
      </span>
      <select name={key} defaultValue={value ?? ""} required={required}>
        <option value="">Выберите…</option>
        {rows.map((row) => (
          <option key={row.id} value={String(useCode ? row.code : row.id)}>
            {String(row.name ?? row.label ?? row.code)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <Link className="a-back" href="/admin/products">
        <ArrowLeft size={15} />
        Все товары
      </Link>
      <Heading
        title={isNew ? "Новый товар" : (data?.name ?? "Карточка товара")}
        eyebrow="Каталог"
      >
        {data && <Badge value={data.status} />}
        {data && canPublish && (
          <>
            {data.status !== "published" && (
              <button
                className="a-button a-primary"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({ path: `products/${id}/publish` })
                }
              >
                Опубликовать
              </button>
            )}
            {data.status === "published" && (
              <button
                className="a-button"
                disabled={action.isPending}
                onClick={() => action.mutate({ path: `products/${id}/hide` })}
              >
                Скрыть
              </button>
            )}
            {data.status !== "archived" && (
              <button
                className="a-button"
                onClick={() => {
                  action.reset();
                  setModal("archive");
                }}
              >
                В архив
              </button>
            )}
          </>
        )}
      </Heading>
      <ErrorBox
        error={product.error ?? dictionaries.error}
        retry={() => {
          if (!isNew) void product.refetch();
          void dictionaries.refetch();
        }}
      />
      <ErrorBox error={!modal ? (localError ?? action.error) : null} />
      {(!isNew && product.isPending) || dictionaries.isPending ? (
        <Loading />
      ) : (
        dictionaries.data &&
        (isNew || data) && (
          <>
            <nav className="a-section-nav" aria-label="Разделы формы товара">
              {(
                [
                  ["product-main", "Основное"],
                  ["product-media", "Медиа"],
                  ["product-prices", "Цена"],
                  ["product-variants", "Варианты"],
                  ["product-attributes", "Характеристики"],
                  ["product-seo", "SEO"],
                ] as const
              )
                .filter(
                  ([key]) =>
                    !isNew ||
                    !["product-media", "product-variants"].includes(key),
                )
                .map(([key, label]) => (
                  <a key={key} href={`#${key}`}>
                    {label}
                  </a>
                ))}
            </nav>
            <form onSubmit={save} key={`${id}-${product.dataUpdatedAt}`}>
              <fieldset disabled={!canWrite || action.isPending}>
                <div className="a-editor-grid">
                  <Panel title="Основное" id="product-main">
                    <div className="a-form">
                      <div className="a-form-grid">
                        <label className="a-field a-full">
                          <span>Название *</span>
                          <input
                            name="name"
                            defaultValue={data?.name}
                            required
                            minLength={2}
                            maxLength={200}
                          />
                        </label>
                        <label className="a-field">
                          <span>Артикул *</span>
                          <input
                            name="sku"
                            defaultValue={data?.sku}
                            required
                            pattern="[A-Za-z0-9_-]+"
                            maxLength={64}
                          />
                        </label>
                        <label className="a-field">
                          <span>URL slug</span>
                          <input
                            name="slug"
                            defaultValue={data?.slug ?? ""}
                            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                            maxLength={160}
                            placeholder="Генерируется из названия"
                          />
                        </label>
                        {selectField(
                          "categoryId",
                          "Категория",
                          dictionaries.data.categories,
                          data?.categoryId,
                          true,
                        )}
                        <label className="a-field a-full">
                          <span>Краткое описание</span>
                          <input
                            name="shortDescription"
                            defaultValue={data?.shortDescription ?? ""}
                            maxLength={500}
                            placeholder="Одна строка для карточки в каталоге"
                          />
                        </label>
                        <div className="a-field a-full">
                          <span>Коллекции</span>
                          <div className="a-collection-options">
                            {dictionaries.data.collections.map((row) => (
                              <label className="a-check" key={String(row.id)}>
                                <span>{String(row.name)}</span>
                                <input
                                  type="checkbox"
                                  name="collectionIds"
                                  value={String(row.id)}
                                  defaultChecked={
                                    data?.collectionIds?.includes(
                                      String(row.id),
                                    ) ?? false
                                  }
                                />
                              </label>
                            ))}
                            {!dictionaries.data.collections.length && (
                              <span className="a-muted">
                                Коллекций пока нет
                              </span>
                            )}
                          </div>
                        </div>
                        <label className="a-field a-full">
                          <span>Описание</span>
                          <textarea
                            rows={6}
                            name="description"
                            defaultValue={data?.description}
                          />
                        </label>
                        <div
                          className="a-full a-editor-anchor"
                          id="product-attributes"
                        >
                          <h2>Характеристики</h2>
                        </div>
                        {selectField(
                          "materialCode",
                          "Материал",
                          dictionaries.data.materials,
                          data?.materialCode,
                          false,
                          true,
                        )}
                        {selectField(
                          "productTypeCode",
                          "Тип товара",
                          dictionaries.data.types,
                          data?.productTypeCode,
                          false,
                          true,
                        )}
                        <label className="a-field a-full">
                          <span>Состав</span>
                          <input
                            name="composition"
                            defaultValue={data?.composition ?? ""}
                          />
                        </label>
                        <label className="a-field">
                          <span>Посадка</span>
                          <input
                            name="fit"
                            defaultValue={data?.fit ?? ""}
                            maxLength={60}
                          />
                        </label>
                        <label className="a-field">
                          <span>Страна производства</span>
                          <input
                            name="countryOfOrigin"
                            defaultValue={data?.countryOfOrigin ?? ""}
                            maxLength={60}
                          />
                        </label>
                        <label className="a-field a-full">
                          <span>Уход</span>
                          <textarea
                            rows={3}
                            name="care"
                            defaultValue={data?.care ?? ""}
                          />
                        </label>
                      </div>
                    </div>
                  </Panel>
                  <div className="a-editor-side">
                    <Panel title="Витрина">
                      <div className="a-form">
                        {[
                          ["isNew", "Новинка"],
                          ["isFeatured", "Рекомендуемый"],
                          ["isBestseller", "Бестселлер"],
                        ].map(([key, label]) => (
                          <label className="a-check" key={key}>
                            <span>{label}</span>
                            <input
                              name={key}
                              type="checkbox"
                              defaultChecked={Boolean(data?.[key as "isNew"])}
                            />
                          </label>
                        ))}
                      </div>
                    </Panel>
                    <Panel title="Поисковая оптимизация" id="product-seo">
                      <div className="a-form">
                        <label className="a-field">
                          <span>SEO заголовок</span>
                          <input
                            name="seoTitle"
                            defaultValue={data?.seoTitle ?? ""}
                            maxLength={200}
                          />
                        </label>
                        <div className="a-seo-preview">
                          <small>
                            skos.store / product / {data?.slug ?? "novyy-tovar"}
                          </small>
                          <strong>
                            {data?.seoTitle || data?.name || "Название товара"}
                          </strong>
                          <p>
                            {data?.seoDescription ||
                              data?.shortDescription ||
                              "Описание страницы в поисковой выдаче"}
                          </p>
                        </div>
                        <label className="a-field">
                          <span>SEO описание</span>
                          <textarea
                            name="seoDescription"
                            defaultValue={data?.seoDescription ?? ""}
                            maxLength={400}
                            rows={4}
                          />
                        </label>
                      </div>
                    </Panel>
                    {isNew && (
                      <Panel title="Цена и первый вариант" id="product-prices">
                        <div className="a-form">
                          <label className="a-field">
                            <span>Валюта</span>
                            <select name="currency">
                              <option>RUB</option>
                            </select>
                          </label>
                          <label className="a-field">
                            <span>Цена</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              name="price"
                            />
                          </label>
                          {selectField(
                            "colorCode",
                            "Цвет",
                            dictionaries.data.colors,
                            null,
                            false,
                            true,
                          )}
                          {selectField(
                            "sizeCode",
                            "Размер",
                            dictionaries.data.sizes,
                            null,
                            false,
                            true,
                          )}
                          <label className="a-field">
                            <span>Начальный остаток</span>
                            <input
                              name="initialStock"
                              type="number"
                              min="0"
                              step="1"
                              defaultValue="0"
                            />
                          </label>
                        </div>
                      </Panel>
                    )}
                  </div>
                </div>
                {canWrite && (
                  <div className="a-savebar">
                    <span>
                      {isNew
                        ? "Товар будет создан как черновик"
                        : "Изменения сохраняются в каталоге магазина"}
                    </span>
                    <button
                      className="a-button a-primary"
                      disabled={action.isPending}
                    >
                      {action.isPending ? "Сохранение…" : "Сохранить товар"}
                    </button>
                  </div>
                )}
              </fieldset>
            </form>
            {data && (
              <>
                <Panel
                  title="Цены по рынкам"
                  id="product-prices"
                  extra={
                    canWrite && (
                      <button
                        className="a-button a-small"
                        onClick={() => {
                          action.reset();
                          setLocalError(null);
                          setModal("prices");
                        }}
                      >
                        Изменить цены
                      </button>
                    )
                  }
                >
                  <div className="a-price-list">
                    {["RUB"].map((currency) => (
                      <div key={currency}>
                        <span>Россия · RUB</span>
                        <strong>
                          {money(
                            data.prices.find(
                              (price) => price.currency === currency,
                            ),
                          )}
                        </strong>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel
                  title="Варианты товара"
                  id="product-variants"
                  extra={
                    canWrite && (
                      <button
                        className="a-button a-small"
                        onClick={() => {
                          action.reset();
                          setModal("variant");
                        }}
                      >
                        <Plus size={14} />
                        Добавить вариант
                      </button>
                    )
                  }
                >
                  <Table
                    rows={data.variants as unknown as Row[]}
                    columns={[
                      ["sku", "SKU"],
                      ["colorName", "Цвет"],
                      ["sizeLabel", "Размер"],
                      ["onHand", "На складе"],
                      ["reserved", "Резерв"],
                      ["available", "Доступно"],
                      ["status", "Статус"],
                    ]}
                    actions={
                      canWrite
                        ? (row) => (
                            <button
                              className="a-button a-small"
                              disabled={action.isPending}
                              onClick={() =>
                                action.mutate({
                                  path: `products/${id}/variants/${row.id}`,
                                  method: "PATCH",
                                  body: {
                                    status:
                                      row.status === "active"
                                        ? "disabled"
                                        : "active",
                                  },
                                })
                              }
                            >
                              {row.status === "active"
                                ? "Отключить"
                                : "Включить"}
                            </button>
                          )
                        : undefined
                    }
                  />
                </Panel>
                <Panel
                  title="Фотографии"
                  id="product-media"
                  extra={
                    canMedia && (
                      <button
                        className="a-button a-small"
                        onClick={() => {
                          action.reset();
                          setLocalError(null);
                          setModal("image");
                        }}
                      >
                        <ImagePlus size={15} />
                        Загрузить фото
                      </button>
                    )
                  }
                >
                  <div className="a-image-grid">
                    {data.images.map((image) => (
                      <div key={image.id} className="a-product-image">
                        {/* eslint-disable @next/next/no-img-element -- Admin images are loaded directly from backend media storage. */}
                        <img src={image.url} alt={image.alt || data.name} />
                        <div>
                          <span>
                            {image.isPrimary
                              ? "Главное фото"
                              : image.alt || "Фото товара"}
                          </span>
                          {canMedia && (
                            <button
                              className="a-icon-button"
                              aria-label="Удалить фото"
                              onClick={() => {
                                action.reset();
                                setDeleteImage(image.id);
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                        {canMedia && !image.isPrimary && (
                          <button
                            className="a-button a-small"
                            disabled={action.isPending}
                            onClick={() =>
                              action.mutate({
                                path: `products/${id}/images/${image.id}`,
                                method: "PATCH",
                                body: { isPrimary: true },
                              })
                            }
                          >
                            Сделать главным
                          </button>
                        )}
                      </div>
                    ))}
                    {!data.images.length && (
                      <p className="a-muted">
                        Загрузите изображения товара для публикации.
                      </p>
                    )}
                  </div>
                </Panel>
              </>
            )}
          </>
        )
      )}
      {modal === "prices" && data && (
        <Modal title="Цены по рынкам" close={() => setModal("")}>
          <FieldsForm
            fields={["RUB"].flatMap((currency) => [
              {
                key: currency,
                label: `Цена, ${currency}`,
                type: "money" as const,
                min: 0.01,
              },
              {
                key: `${currency}Old`,
                label: `Цена до скидки, ${currency}`,
                type: "money" as const,
                min: 0.01,
              },
            ])}
            initial={Object.fromEntries(
              data.prices.flatMap((price) => [
                [price.currency, price.amount],
                [`${price.currency}Old`, price.compareAtAmount ?? ""],
              ]),
            )}
            busy={action.isPending}
            error={action.error}
            onSubmit={(body) =>
              action.mutate(
                {
                  path: `products/${id}/prices`,
                  method: "PUT",
                  body: ["RUB"]
                    .filter((currency) => body[currency] !== null)
                    .map((currency) => ({
                      currency,
                      amount: body[currency],
                      compareAtAmount: body[`${currency}Old`] ?? null,
                    })),
                },
                { onSuccess: () => setModal("") },
              )
            }
          />
        </Modal>
      )}
      {modal === "variant" && dictionaries.data && (
        <Modal title="Добавить вариант" close={() => setModal("")}>
          <form
            className="a-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              action.mutate(
                {
                  path: `products/${id}/variants`,
                  body: {
                    colorCode: form.get("colorCode"),
                    sizeCode: form.get("sizeCode"),
                    initialStock: Number(form.get("stock")),
                  },
                },
                { onSuccess: () => setModal("") },
              );
            }}
          >
            <ErrorBox error={action.error} />
            {selectField(
              "colorCode",
              "Цвет",
              dictionaries.data.colors,
              null,
              true,
              true,
            )}
            {selectField(
              "sizeCode",
              "Размер",
              dictionaries.data.sizes,
              null,
              true,
              true,
            )}
            <label className="a-field">
              <span>Начальный остаток</span>
              <input
                name="stock"
                type="number"
                min="0"
                step="1"
                defaultValue="0"
                required
              />
            </label>
            <button className="a-button a-primary" disabled={action.isPending}>
              Добавить
            </button>
          </form>
        </Modal>
      )}
      {modal === "image" && (
        <Modal title="Загрузить фото товара" close={() => setModal("")}>
          <form className="a-form" onSubmit={upload}>
            <ErrorBox error={localError ?? action.error} />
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
              <span>Описание изображения</span>
              <input name="alt" maxLength={250} />
            </label>
            <button className="a-button a-primary" disabled={action.isPending}>
              Загрузить
            </button>
          </form>
        </Modal>
      )}
      {modal === "archive" && (
        <Modal title="Переместить товар в архив?" close={() => setModal("")}>
          <div className="a-form">
            <p>Товар «{data?.name}» будет снят с витрины.</p>
            <ErrorBox error={action.error} />
            <button
              className="a-button a-primary"
              disabled={action.isPending}
              onClick={() =>
                action.mutate(
                  { path: `products/${id}/archive` },
                  { onSuccess: () => setModal("") },
                )
              }
            >
              В архив
            </button>
          </div>
        </Modal>
      )}
      {deleteImage && (
        <Modal title="Удалить фото?" close={() => setDeleteImage(null)}>
          <div className="a-form">
            <ErrorBox error={action.error} />
            <button
              className="a-button a-danger"
              disabled={action.isPending}
              onClick={() =>
                action.mutate(
                  {
                    path: `products/${id}/images/${deleteImage}`,
                    method: "DELETE",
                  },
                  { onSuccess: () => setDeleteImage(null) },
                )
              }
            >
              Удалить
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function OrderDetail({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["admin", "order", id],
    queryFn: () => adminApi<Order>(`orders/${id}`),
  });
  const action = useAction();
  const canWrite = useCan("orders.write"),
    canRefund = useCan("refunds.create"),
    canPayments = useCan("payments.read");
  const [modal, setModal] = useState("");
  const [refundKey, setRefundKey] = useState("");
  const data = query.data;
  const fields: Record<string, Field[]> = {
    resolve: [
      {
        key: "body",
        label: "Как решена проблема",
        type: "textarea",
        required: true,
      },
    ],
    note: [
      {
        key: "body",
        label: "Внутренняя заметка",
        type: "textarea",
        required: true,
      },
    ],
    shipment: [
      { key: "carrierName", label: "Служба доставки" },
      { key: "trackingNumber", label: "Трек-номер" },
      { key: "trackingUrl", label: "Ссылка отслеживания (https://)" },
    ],
    refund: [
      {
        key: "amount",
        label: `Сумма возврата, ${data?.total.currency ?? ""}`,
        type: "money",
        required: true,
        min: 0.01,
      },
      {
        key: "reason",
        label: "Причина возврата (не менее 3 символов)",
        required: true,
        type: "textarea",
      },
    ],
    paid: [],
  };
  function open(mode: string) {
    action.reset();
    setModal(mode);
    if (mode === "refund") setRefundKey(crypto.randomUUID());
  }
  return (
    <>
      <Link className="a-back" href="/admin/orders">
        <ArrowLeft size={15} />
        Все заказы
      </Link>
      <Heading
        title={data ? `Заказ ${data.number}` : "Заказ"}
        eyebrow={data ? date(data.createdAt) : "Продажи"}
      >
        <button className="a-button" onClick={() => void query.refetch()}>
          <RefreshCw size={15} />
          Обновить
        </button>
        {data && <Badge value={data.lifecycleStatus ?? data.status} />}
      </Heading>
      <ErrorBox error={query.error} retry={() => void query.refetch()} />
      <ErrorBox error={!modal ? action.error : null} />
      {query.isPending ? (
        <Loading />
      ) : (
        data && (
          <>
            {data.requiresAttention && (
              <div className="a-notice">
                <strong>Заказ требует внимания</strong>
                <p>{data.attentionReason}</p>
                {canWrite && (
                  <button
                    className="a-button"
                    disabled={action.isPending}
                    onClick={() => open("resolve")}
                  >
                    Отметить решённым
                  </button>
                )}
              </div>
            )}
            <div className="a-editor-grid">
              <div>
                <Panel title="Состав заказа">
                  <Table
                    rows={data.items as unknown as Row[]}
                    columns={[
                      ["name", "Товар"],
                      ["sku", "SKU"],
                      ["colorName", "Цвет"],
                      ["sizeLabel", "Размер"],
                      ["quantity", "Количество"],
                      ["lineTotal", "Сумма"],
                    ]}
                  />
                  <div className="a-order-total">
                    <span>Итого</span>
                    <strong>{money(data.total)}</strong>
                  </div>
                </Panel>
                <Panel title="История заказа">
                  <div className="a-timeline">
                    {data.fullHistory.map((event, i) => (
                      <div key={i}>
                        <i />
                        <div>
                          <strong>
                            {statusLabels[event.toStatus] ?? event.toStatus}
                          </strong>
                          <p>{event.comment}</p>
                          <small>{date(event.createdAt)}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel
                  title="Внутренние заметки"
                  extra={
                    canWrite && (
                      <button
                        className="a-button a-small"
                        onClick={() => open("note")}
                      >
                        <Plus size={14} />
                        Добавить
                      </button>
                    )
                  }
                >
                  <div className="a-panel-body">
                    {data.notes.length ? (
                      data.notes.map((note) => (
                        <div className="a-note" key={note.id}>
                          <p>{note.body}</p>
                          <small className="a-muted">
                            {date(note.createdAt)}
                          </small>
                        </div>
                      ))
                    ) : (
                      <p className="a-muted">Пока нет заметок.</p>
                    )}
                  </div>
                </Panel>
              </div>
              <div className="a-editor-side">
                <Panel title="Покупатель">
                  <div className="a-panel-body a-contact">
                    <strong>{data.recipient.name}</strong>
                    <span>{data.recipient.phone}</span>
                    <span>{data.recipient.email}</span>
                    <span className="a-muted">
                      {data.recipient.addressSummary}
                    </span>
                  </div>
                </Panel>
                <Panel
                  title="Доставка"
                  extra={
                    canWrite && (
                      <button
                        className="a-button a-small"
                        onClick={() => open("shipment")}
                      >
                        Изменить
                      </button>
                    )
                  }
                >
                  <div className="a-panel-body a-contact">
                    <strong>{data.shippingMethodTitle}</strong>
                    {data.shipmentsAdmin.map((shipment, index) => (
                      <div key={index}>
                        {shipment.carrierName}
                        <p>
                          {shipment.trackingNumber || "Трек-номер не указан"}
                        </p>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Оплата">
                  <div className="a-panel-body a-contact">
                    <strong>{data.paymentMethodTitle}</strong>
                    <Badge value={data.paymentStatus} />
                    <div>Оплачено: {money(data.paidAmount)}</div>
                    <div>Возвращено: {money(data.refundedAmount)}</div>
                    {canPayments &&
                      data.payments.map((payment) => (
                        <div key={payment.id}>
                          {payment.provider} · {money(payment)} ·{" "}
                          {statusLabels[payment.status] ?? payment.status}
                        </div>
                      ))}
                    {canWrite &&
                      data.paymentStatus === "unpaid" &&
                      data.payment.kind !== "online" && (
                        <button
                          className="a-button"
                          onClick={() => open("paid")}
                        >
                          Подтвердить оплату при получении
                        </button>
                      )}
                    {canRefund &&
                      data.paidAmount.amount > data.refundedAmount.amount && (
                        <button
                          className="a-button"
                          onClick={() => open("refund")}
                        >
                          Вернуть средства
                        </button>
                      )}
                  </div>
                </Panel>
                {canWrite && data.allowedTransitions.length > 0 && (
                  <Panel title="Следующий шаг">
                    <div className="a-form">
                      {data.allowedTransitions.map((to) => (
                        <button
                          className="a-button"
                          key={to}
                          onClick={() => open(`transition:${to}`)}
                        >
                          {statusLabels[to] ?? to}
                        </button>
                      ))}
                    </div>
                  </Panel>
                )}
              </div>
            </div>
          </>
        )
      )}
      {modal && data && (
        <Modal
          title={
            modal.startsWith("transition:")
              ? `Изменить статус: ${statusLabels[modal.split(":")[1]!] ?? modal.split(":")[1]}`
              : (
                  {
                    resolve: "Решить проблему заказа",
                    note: "Добавить заметку",
                    shipment: "Доставка заказа",
                    refund: "Возврат средств",
                    paid: "Подтвердить получение оплаты?",
                  } as Record<string, string>
                )[modal]!
          }
          close={() => setModal("")}
        >
          <FieldsForm
            fields={
              modal.startsWith("transition:")
                ? [
                    {
                      key: "comment",
                      label: "Комментарий",
                      type: "textarea",
                      required: modal.endsWith("cancelled"),
                    },
                  ]
                : fields[modal]!
            }
            initial={
              modal === "shipment"
                ? ((data.shipmentsAdmin[0] as unknown as Row) ?? {})
                : {}
            }
            busy={action.isPending}
            error={action.error}
            submitLabel="Подтвердить"
            onSubmit={(body) => {
              const transition = modal.startsWith("transition:");
              action.mutate(
                {
                  path: `orders/${id}/${transition ? "transitions" : ({ resolve: "resolve-attention", note: "notes", shipment: "shipment", refund: "refunds", paid: "mark-paid" } as Record<string, string>)[modal]}`,
                  method: modal === "shipment" ? "PUT" : "POST",
                  body: transition
                    ? { ...body, to: modal.split(":")[1] }
                    : body,
                  idempotencyKey: modal === "refund" ? refundKey : undefined,
                },
                { onSuccess: () => setModal("") },
              );
            }}
          />
        </Modal>
      )}
    </>
  );
}
