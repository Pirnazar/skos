"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { VirtualWardrobeView } from "./virtual-wardrobe-view";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Plus,
  Shirt,
  FolderTree,
  Layers,
  Ruler,
  Ticket,
  Image,
  CreditCard,
  Wallet,
  Truck,
  History,
  CircleHelp,
  ShoppingCart,
  Undo2,
  Warehouse,
  House,
  Images,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Sparkles,
  Settings,
  ShieldCheck,
  Store,
  Tag,
  Users,
  X,
} from "lucide-react";
import { adminApi } from "./client";
import { resources } from "./resources";
import type { Admin } from "./types";
import { AdminContext, ErrorBox, Loading, Modal } from "./ui";
import type { Page, Row } from "./types";
import { ProductsView } from "./products-view";
import { HomeEditor } from "./home-editor";
import {
  Dashboard,
  ResourceView,
  SettingsView,
  IntegrationsView,
  ReadinessView,
} from "./views";
import { ProductEditor, OrderDetail } from "./editors";
const icons: Record<string, typeof Package> = {
  dashboard: LayoutDashboard,
  "home-blocks": House,
  media: Images,
  analytics: BarChart3,
  orders: ShoppingCart,
  returns: Undo2,
  customers: Users,
  products: Shirt,
  categories: FolderTree,
  collections: Layers,
  sizes: Ruler,
  banners: Image,
  payments: CreditCard,
  refunds: Wallet,
  "shipping-methods": Truck,
  "payment-methods": CreditCard,
  faq: CircleHelp,
  inventory: Warehouse,
  promotions: Ticket,
  staff: Users,
  roles: ShieldCheck,
  settings: Settings,
  "virtual-wardrobe": Sparkles,
  "audit-logs": History,
};
function Login({ authenticated }: { authenticated: () => void }) {
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await adminApi<{ status: "authenticated" }>("auth/login", {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      authenticated();
    } catch (cause) {
      setError(cause as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="a-login">
      <section className="a-login-brand">
        <Link className="a-wordmark" href="/ru">
          SKOS<span>ADMIN</span>
        </Link>
        <div>
          <div className="a-eyebrow">Рабочее пространство</div>
          <h1>
            Всё для вашего
            <br />
            магазина.
          </h1>
          <p>
            Каталог, заказы и покупатели —<br />в одном месте.
          </p>
        </div>
        <div className="a-login-bottom">
          <span>Хороший стиль доступен каждому.</span>
          <span>SKOS / MANAGEMENT</span>
        </div>
      </section>
      <section className="a-login-form">
        <div className="a-login-card">
          <ShieldCheck size={32} />
          <div className="a-eyebrow">SKOS ADMIN</div>
          <h2>Вход в панель</h2>
          <p className="a-muted">
            Используйте учётную запись сотрудника магазина.
          </p>
          <ErrorBox error={error} />
          <form onSubmit={submit} className="a-form">
            <fieldset disabled={busy}>
              <label className="a-field">
                <span>Email</span>
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  placeholder="name@skos.com"
                />
              </label>
              <label className="a-field">
                <span>Пароль</span>
                <input
                  type="password"
                  name="password"
                  required
                  autoComplete="current-password"
                />
              </label>
              <button className="a-button a-primary" disabled={busy}>
                {busy ? "Проверка…" : "Продолжить"}
                <ChevronRight size={16} />
              </button>
            </fieldset>
          </form>
          <Link href="/ru" className="a-back-store">
            Вернуться в магазин <ArrowUpRight size={14} />
          </Link>
        </div>
      </section>
    </main>
  );
}
function Workspace({ section, id }: { section: string; id?: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);
  const [logoutError, setLogoutError] = useState<Error | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [expired, setExpired] = useState(false);
  const me = useQuery({
    queryKey: ["admin", "me"],
    queryFn: () => adminApi<Admin>("me"),
    retry: false,
    staleTime: 60000,
    refetchInterval: 60000,
  });
  const search = useQuery({
    queryKey: ["admin", "global-search", searchTerm],
    enabled: searchOpen && searchTerm.length >= 2 && !!me.data && !expired,
    queryFn: async () => {
      const paths = (
        [
          ["products", "Товары", "catalog.read"],
          ["orders", "Заказы", "orders.read"],
          ["customers", "Клиенты", "customers.read"],
        ] as const
      ).filter(([, , permission]) => me.data?.permissions.includes(permission));
      return Promise.all(
        paths.map(async ([path, label]) => ({
          path,
          label,
          data: await adminApi<Page<Row>>(
            `${path}?q=${encodeURIComponent(searchTerm)}&page_size=5`,
          ),
        })),
      );
    },
  });
  useEffect(() => {
    const onExpired = () => {
      setExpired(true);
      client.clear();
    };
    window.addEventListener("admin:expired", onExpired);
    return () => window.removeEventListener("admin:expired", onExpired);
  }, [client]);
  async function logout() {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await adminApi("auth/logout", { method: "POST" });
      setExpired(true);
      client.clear();
      router.replace("/admin/login");
    } catch (cause) {
      setLogoutError(cause as Error);
    } finally {
      setLoggingOut(false);
    }
  }
  if (expired || (me.error && "status" in me.error && me.error.status === 401))
    return (
      <Login
        authenticated={() => {
          setExpired(false);
          client.clear();
          void me.refetch();
          if (section === "login") router.replace("/admin");
        }}
      />
    );
  if (me.isPending)
    return (
      <div className="a-boot">
        <Loading />
      </div>
    );
  if (!me.data) {
    return (
      <div className="a-boot">
        <ErrorBox error={me.error} retry={() => void me.refetch()} />
      </div>
    );
  }
  const admin = me.data;
  const current =
    section === "login"
      ? "dashboard"
      : section === "inventory" && id === "movements"
        ? "inventory/movements"
        : section;
  const resource = resources[current];
  const allowed = resource && admin.permissions.includes(resource.permission);
  const menuEntries = Object.entries(resources).filter(
    ([key, value]) =>
      !key.includes("/") && admin.permissions.includes(value.permission),
  );
  const navCurrent = ["colors", "materials", "product-types"].includes(current)
    ? "sizes"
    : current;
  const groups = [
    "Обзор",
    "Продажи",
    "Каталог",
    "Маркетинг",
    "Контент",
    "Финансы",
    "Логистика",
    "Управление",
  ].filter((group) => menuEntries.some(([, value]) => value.group === group));
  const displayName =
    [admin.firstName, admin.lastName].filter(Boolean).join(" ") || admin.email;
  return (
    <AdminContext.Provider value={admin}>
      <div className={`a-app ${collapsed ? "a-collapsed" : ""}`}>
        {mobile && (
          <button
            className="a-nav-backdrop"
            aria-label="Закрыть меню"
            onClick={() => setMobile(false)}
          />
        )}
        <aside className={`a-sidebar ${mobile ? "a-sidebar-open" : ""}`}>
          <div className="a-sidebar-brand">
            <Link href="/admin" className="a-wordmark">
              <b className="a-full-logo">SKOS</b>
              <b className="a-short-logo">S</b>
              <span>ADMIN</span>
            </Link>
            <button
              className="a-icon-button a-mobile-only"
              aria-label="Закрыть меню"
              onClick={() => setMobile(false)}
            >
              <X size={18} />
            </button>
          </div>
          <nav aria-label="Разделы администратора">
            {groups.map((group) => (
              <div className="a-nav-group" key={group}>
                <button
                  className="a-nav-label"
                  aria-expanded={!closedGroups.includes(group)}
                  onClick={() =>
                    setClosedGroups((values) =>
                      values.includes(group)
                        ? values.filter((value) => value !== group)
                        : [...values, group],
                    )
                  }
                >
                  {group === "Контент" ? "Контент сайта" : group}
                  <ChevronDown size={12} />
                </button>
                <div
                  className={
                    closedGroups.includes(group) ? "a-group-closed" : ""
                  }
                >
                  {menuEntries
                    .filter(([, value]) => value.group === group)
                    .filter(
                      ([key]) =>
                        !["colors", "materials", "product-types"].includes(key),
                    )
                    .map(([key, value]) => {
                      const Icon =
                        icons[key] ??
                        (group === "Контент"
                          ? FileText
                          : group === "Управление"
                            ? Settings
                            : Tag);
                      return (
                        <Link
                          key={key}
                          href={
                            key === "dashboard" ? "/admin" : `/admin/${key}`
                          }
                          className={`a-nav-item ${navCurrent === key || navCurrent.startsWith(key + "/") ? "a-nav-active" : ""}`}
                          aria-current={navCurrent === key ? "page" : undefined}
                          title={value.label}
                          onClick={() => setMobile(false)}
                        >
                          <Icon size={17} />
                          <span>
                            {key === "sizes"
                              ? "Размеры и характеристики"
                              : value.label}
                          </span>
                        </Link>
                      );
                    })}
                </div>
              </div>
            ))}
          </nav>
          <div className="a-sidebar-footer">
            <div>
              <strong>SKOS Admin</strong>
              <small>Управление магазином</small>
            </div>
            <button
              className="a-icon-button a-collapse-toggle"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
            >
              {collapsed ? (
                <PanelLeftOpen size={17} />
              ) : (
                <PanelLeftClose size={17} />
              )}
            </button>
          </div>
        </aside>
        <div className="a-workspace">
          <header className="a-topbar">
            <div className="a-topbar-left">
              <button
                className="a-icon-button a-mobile-only"
                onClick={() => setMobile(true)}
                aria-label="Открыть меню"
              >
                <Menu size={20} />
              </button>
              <Link className="a-mobile-wordmark" href="/admin">
                SKOS
              </Link>
              <button
                className="a-global-search"
                onClick={() => setSearchOpen(true)}
                aria-label="Поиск товаров, заказов, клиентов"
              >
                <Search size={16} />
                <span>Поиск товаров, заказов, клиентов…</span>
                <kbd>⌘K</kbd>
              </button>
            </div>
            <div className="a-topbar-right">
              {admin.permissions.includes("catalog.write") && (
                <Link
                  className="a-button a-primary a-create-button"
                  href="/admin/products/new"
                >
                  <Plus size={16} />
                  <span>Создать</span>
                </Link>
              )}
              <Link className="a-store-link" href="/ru" target="_blank">
                <Store size={16} />
                <span>Магазин</span>
              </Link>
              <span className="a-avatar">{displayName[0]?.toUpperCase()}</span>
              <div className="a-user">
                <strong>{displayName}</strong>
                <small>{admin.roles.join(", ")}</small>
              </div>
              <button
                className="a-icon-button"
                onClick={() => void logout()}
                disabled={loggingOut}
                title="Выйти"
                aria-label="Выйти"
              >
                <LogOut size={17} />
              </button>
            </div>
          </header>
          <main className="a-main">
            {["sizes", "colors", "materials", "product-types"].includes(
              current,
            ) &&
              allowed && (
                <nav
                  className="a-catalog-tabs"
                  aria-label="Справочники каталога"
                >
                  {[
                    ["sizes", "Размеры"],
                    ["colors", "Цвета"],
                    ["materials", "Материалы"],
                    ["product-types", "Типы товаров"],
                  ].map(([key, label]) => (
                    <Link
                      key={key}
                      href={`/admin/${key}`}
                      aria-current={current === key ? "page" : undefined}
                    >
                      {label}
                    </Link>
                  ))}
                </nav>
              )}
            <ErrorBox error={logoutError} />
            <ErrorBox
              error={me.isError && me.data ? me.error : null}
              retry={() => void me.refetch()}
            />
            {!resource ? (
              <div className="a-empty">
                <h1>Раздел не найден</h1>
                <Link className="a-button" href="/admin">
                  На главную
                </Link>
              </div>
            ) : !allowed ? (
              <div className="a-empty">
                <ShieldCheck size={32} />
                <h1>Нет доступа к разделу</h1>
                <p>Ваша роль не включает право {resource.permission}.</p>
              </div>
            ) : current === "dashboard" || current === "analytics" ? (
              <Dashboard analyticsOnly={current === "analytics"} />
            ) : current === "products" && id ? (
              <ProductEditor id={id} />
            ) : current === "products" ? (
              <ProductsView />
            ) : current === "home-blocks" ? (
              <HomeEditor />
            ) : current === "orders" && id ? (
              <OrderDetail id={id} />
            ) : current === "settings" ? (
              <SettingsView />
            ) : current === "virtual-wardrobe" ? (
              <VirtualWardrobeView />
            ) : current === "integrations" ? (
              <IntegrationsView />
            ) : current === "compliance" ? (
              <ReadinessView />
            ) : (
              <ResourceView
                key={current}
                section={current}
                resource={resource}
              />
            )}
          </main>
          <footer className="a-workspace-footer">
            <span>SKOS ADMIN</span>
            <span>Единое пространство управления магазином</span>
          </footer>
        </div>
        <nav className="a-bottom-nav" aria-label="Быстрый переход">
          {(
            [
              ["dashboard", "Главная"],
              ["orders", "Заказы"],
              ["customers", "Клиенты"],
              ["inventory", "Остатки"],
            ] as const
          )
            .filter(([key]) =>
              admin.permissions.includes(resources[key]!.permission),
            )
            .map(([key, label]) => {
              const Icon = icons[key] ?? Menu;
              return (
                <Link
                  key={key}
                  href={key === "dashboard" ? "/admin" : `/admin/${key}`}
                  aria-current={current === key ? "page" : undefined}
                >
                  <Icon size={20} />
                  <span>{label}</span>
                </Link>
              );
            })}
          <button onClick={() => setMobile(true)}>
            <Menu size={20} />
            <span>Ещё</span>
          </button>
        </nav>
        {searchOpen && (
          <Modal title="Поиск по магазину" close={() => setSearchOpen(false)}>
            <div className="a-form">
              <label className="a-field">
                <span>Название, артикул, номер заказа или email</span>
                <input
                  autoFocus
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Введите минимум 2 символа"
                  maxLength={100}
                />
              </label>
              <ErrorBox
                error={search.error}
                retry={() => void search.refetch()}
              />
              {searchTerm.length >= 2 && search.isPending ? (
                <Loading />
              ) : (
                search.data?.map(({ path, label, data }) => (
                  <section className="a-search-results" key={path}>
                    <h3>{label}</h3>
                    {data.items.length ? (
                      data.items.map((row) => (
                        <Link
                          key={String(row.id)}
                          href={
                            path === "customers"
                              ? `/admin/customers?q=${encodeURIComponent(String(row.email ?? searchTerm))}`
                              : `/admin/${path}/${row.id}`
                          }
                          onClick={() => setSearchOpen(false)}
                        >
                          <span>
                            {String(
                              row.name ??
                                row.number ??
                                ([row.firstName, row.lastName]
                                  .filter(Boolean)
                                  .join(" ") ||
                                  row.email),
                            )}
                          </span>
                          <small>
                            {String(
                              row.sku ?? row.email ?? row.customerName ?? "",
                            )}
                          </small>
                          <ChevronRight size={16} />
                        </Link>
                      ))
                    ) : (
                      <p className="a-muted">Ничего не найдено</p>
                    )}
                  </section>
                ))
              )}
            </div>
          </Modal>
        )}
      </div>
    </AdminContext.Provider>
  );
}
export function AdminApp(props: { section: string; id?: string }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            staleTime: 15000,
            refetchOnWindowFocus: false,
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Workspace {...props} />
    </QueryClientProvider>
  );
}
