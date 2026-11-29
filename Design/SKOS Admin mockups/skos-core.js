// SKOS core: market config · MOCK catalogue · shared demo store.
// Single source of truth for every screen. All products, prices and stock are DEMO DATA.
(function () {
  if (window.SKOS) return;

  // ── 1. Markets ─────────────────────────────────────────────────────────────
  // Country, currency, phone format, regions, delivery and payment are config, not UI.
  // To launch Russia: set RU.enabled = true, add price.RUB to products, add labels to SKOS_I18N.
  const MARKETS = {
    TM: {
      code: 'TM', enabled: true, langs: ['ru', 'tm'], defaultLang: 'ru',
      currency: { code: 'TMT', pattern: '{n} TMT' },
      phone: { prefix: '+993', mask: '+993 XX XX XX XX', digits: 11 },
      regions: ['ag', 'ah', 'bn', 'dz', 'lb', 'mr'],
      delivery: [{ id: 'courier', address: true, price: null }, { id: 'pickup', address: false, price: 0 }, { id: 'service', address: true, price: null }],
      payment: [{ id: 'cash', enabled: true }, { id: 'card_on_delivery', enabled: true }, { id: 'online', enabled: false }]
    },
    RU: {
      code: 'RU', enabled: false, langs: ['ru'], defaultLang: 'ru',
      currency: { code: 'RUB', pattern: '{n} ₽' },
      phone: { prefix: '+7', mask: '+7 XXX XXX-XX-XX', digits: 11 },
      regions: ['msk', 'spb'],
      delivery: [{ id: 'courier', address: true, price: null }, { id: 'pickup_point', address: false, price: null }],
      payment: [{ id: 'cash', enabled: true }, { id: 'online', enabled: false }]
    }
  };

  // ── 2. Mock catalogue ──────────────────────────────────────────────────────
  const COLORS = {
    ecru: '#EDE6D6', sand: '#C9B99E', green: '#24392F', graphite: '#3A3D3A', white: '#FFFFFF', brown: '#6B4E3A',
    grey: '#A7A9A4', black: '#1D1F1E', olive: '#6B6E52', navy: '#232B3B', sky: '#B9CCE0', indigo: '#3B5578'
  };
  // stock: units per size (mock). photos: keys in /photos (demo imagery, not SKOS products).
  const P = [
    { id: 'p01', cat: 'tees', type: 'polo', mat: 'cotton', price: { TMT: 350 }, isNew: true, pop: 1, colors: ['ecru', 'sand', 'white'], stock: { S: 4, M: 6, L: 3, XL: 2, XXL: 0 }, photos: ['c1', 'hp1'], gallery: ['pm', 'hero', 'c1', 'pt4', 'pt5'], tone: '#E6E0D3' },
    { id: 'p02', cat: 'tees', type: 'polo', mat: 'cotton', price: { TMT: 280 }, isNew: true, pop: 5, colors: ['navy', 'white', 'green'], stock: { S: 0, M: 5, L: 5, XL: 3, XXL: 1 }, photos: ['c6', 'pr3'], tone: '#E3E3DE' },
    { id: 'p03', cat: 'shirts', type: 'shirt', mat: 'linen', price: { TMT: 390 }, isNew: true, pop: 2, colors: ['green', 'white', 'sand'], stock: { S: 2, M: 4, L: 4, XL: 2, XXL: 1 }, photos: ['c2', 'pr4', 'hp4'], tone: '#DFE2DA' },
    { id: 'p04', cat: 'shirts', type: 'shirt', mat: 'cotton', price: { TMT: 420 }, isNew: false, pop: 3, colors: ['sky', 'white'], stock: { S: 2, M: 4, L: 4, XL: 1, XXL: 0 }, photos: ['c3', 'hp2', 'pr1'], tone: '#E3E6EA' },
    { id: 'p05', cat: 'trousers', type: 'trousers', mat: 'cotton', price: { TMT: 480 }, isNew: false, pop: 4, colors: ['sand', 'graphite', 'olive'], stock: { 46: 3, 48: 5, 50: 4, 52: 2, 54: 0 }, photos: ['c4', 'hp3', 'pr2'], tone: '#DDD5C5' },
    { id: 'p06', cat: 'trousers', type: 'jeans', mat: 'cotton', price: { TMT: 450 }, isNew: false, pop: 6, colors: ['indigo', 'graphite'], stock: { 30: 2, 31: 3, 32: 5, 33: 3, 34: 2, 36: 1 }, photos: ['c7'], tone: '#D8D9D6' },
    { id: 'p07', cat: 'suits', type: 'blazer', mat: 'wool', price: { TMT: 950 }, isNew: true, pop: 8, colors: ['black', 'sand'], stock: { 46: 0, 48: 2, 50: 1, 52: 0 }, photos: ['c5'], tone: '#D6D7D1' },
    { id: 'p08', cat: 'suits', type: 'suit', mat: 'wool', price: { TMT: 2490 }, isNew: false, pop: 10, colors: ['navy', 'graphite'], stock: { 46: 1, 48: 3, 50: 3, 52: 2, 54: 1 }, photos: ['hc1'], tone: '#D3D5D0' },
    { id: 'p09', cat: 'knit', type: 'jumper', mat: 'cotton', price: { TMT: 460 }, isNew: true, pop: 7, colors: ['green', 'sand', 'grey'], stock: { S: 3, M: 4, L: 4, XL: 2 }, photos: ['c8'], tone: '#D9DDD6' },
    { id: 'p10', cat: 'outer', type: 'jacket', mat: 'cotton', price: { TMT: 680 }, isNew: true, pop: 9, colors: ['olive', 'navy'], stock: { S: 2, M: 3, L: 2, XL: 0 }, photos: ['c9'], tone: '#DCD3C6' },
    { id: 'p11', cat: 'knit', type: 'cardigan', mat: 'wool', price: { TMT: 620 }, isNew: false, pop: 12, colors: ['sand', 'ecru'], stock: { S: 1, M: 2, L: 2, XL: 1 }, photos: ['hc4'], tone: '#E4DDD0' },
    { id: 'p12', cat: 'shirts', type: 'shirt', mat: 'viscose', price: { TMT: 410 }, isNew: false, pop: 11, colors: ['navy'], stock: { S: 2, M: 3, L: 3, XL: 2, XXL: 1 }, photos: ['hc5'], tone: '#D7D8DA' },
    { id: 'p13', cat: 'tees', type: 'tee', mat: 'cotton', price: { TMT: 190 }, isNew: false, pop: 13, colors: ['white', 'graphite', 'sand'], stock: { S: 6, M: 8, L: 8, XL: 4, XXL: 2 }, photos: [], tone: '#E8E5DE' },
    { id: 'p14', cat: 'outer', type: 'jacket', mat: 'synth', price: { TMT: 990 }, isNew: false, pop: 15, colors: ['olive', 'black'], stock: { S: 0, M: 0, L: 0, XL: 0 }, photos: [], tone: '#D7D8CF' },
    { id: 'p15', cat: 'acc', type: 'belt', mat: 'leather', price: { TMT: 180 }, isNew: false, pop: 14, colors: ['brown', 'black'], stock: { 90: 5, 95: 5, 100: 4, 105: 2 }, photos: [], tone: '#DED6CB' },
    { id: 'p16', cat: 'acc', type: 'scarf', mat: 'wool', price: { TMT: 240 }, isNew: false, pop: 16, colors: ['sand', 'grey', 'green'], stock: { one: 6 }, photos: [], tone: '#E2DCCF' }
  ];
  P.forEach((p) => {
    p.sizes = Object.keys(p.stock).sort((a, b) => (isNaN(a) || isNaN(b)) ? 0 : a - b);
    if (p.sizes.every((s) => isNaN(s))) p.sizes = Object.keys(p.stock);
    p.total = p.sizes.reduce((a, s) => a + p.stock[s], 0);
    p.status = p.total === 0 ? 'out' : p.total <= 3 ? 'low' : 'in';
    p.gallery = p.gallery || p.photos;
  });
  const BY = Object.fromEntries(P.map((p) => [p.id, p]));
  const CATS = ['suits', 'shirts', 'tees', 'trousers', 'outer', 'knit', 'acc'].map((id) => ({
    id, count: P.filter((p) => p.cat === id).length,
    photo: { suits: 'hc1', shirts: 'c2', tees: 'c1', trousers: 'c4', outer: 'c9', knit: 'c8', acc: '' }[id],
    tone: (P.find((p) => p.cat === id) || {}).tone
  }));
  const SIZE_GROUPS = [{ id: 'top', sizes: ['S', 'M', 'L', 'XL', 'XXL'] }, { id: 'suit', sizes: ['46', '48', '50', '52', '54'] }, { id: 'jeans', sizes: ['30', '31', '32', '33', '34', '36'] }];
  const SEED_CART = [{ pid: 'p01', color: 'ecru', size: 'M', qty: 1 }, { pid: 'p05', color: 'sand', size: '48', qty: 1 }];

  // ── 3. Shared demo store (localStorage — survives navigation between files) ─
  const KEY = 'skos-demo-v2';
  const DEF = { lang: 'ru', market: 'TM', photos: 'demo', cart: SEED_CART, favs: ['p03'], sel: {}, buyNow: null, lastOrder: null, recent: [] };
  const load = () => { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return Object.assign({}, DEF); } };
  let S = load(), toast = null, tt = 0;
  const subs = new Set();
  const emit = () => subs.forEach((f) => { try { f(S); } catch (e) {} });
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  const set = (p) => { S = Object.assign({}, S, typeof p === 'function' ? p(S) : p); save(); emit(); };
  addEventListener('storage', (e) => { if (e.key === KEY) { S = load(); emit(); } });

  const T = () => { const L = window.SKOS_I18N || {}; return L[S.lang] || L.ru || {}; };
  const mk = () => MARKETS[S.market] || MARKETS.TM;
  const num = (n) => Number(n).toLocaleString('ru-RU').replace(/\u00a0/g, '\u2009');
  const priceOf = (p) => p.price[mk().currency.code];

  const SKOS = {
    MARKETS, COLORS, products: P, byId: BY, cats: CATS, sizeGroups: SIZE_GROUPS,
    get state() { return S; }, set,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    ready() { return !!window.SKOS_I18N; },
    t: T, market: mk,
    setLang(l) { if (mk().langs.includes(l)) set({ lang: l }); },
    fmt: (n) => mk().currency.pattern.replace('{n}', num(n)),
    priceOf, price: (p) => SKOS.fmt(priceOf(p)),
    name: (p) => (T().pn || {})[p.id] || p.id,
    colorName: (k) => (T().colors || {})[k] || k,
    sizeLabel: (s) => s === 'one' ? (T().c || {}).onesize : s,
    stockText(p, size) {
      const c = T().c || {}; const n = size ? p.stock[size] : p.total;
      if (!n) return c.out; if (n <= 3) return c.left(n); return c.inStock;
    },
    stockTone(p, size) { const n = size ? p.stock[size] : p.total; return !n ? 'out' : n <= 3 ? 'low' : 'in'; },
    photo: (key) => (S.photos === 'demo' && key ? 'photos/' + key + '.png' : ''),
    setPhotos: (m) => set({ photos: m }),
    // selection per product (colour + size) survives navigation catalog → PDP → cart
    sel(pid) { const p = BY[pid]; return Object.assign({ color: p.colors[0], size: null }, S.sel[pid] || {}); },
    setSel(pid, patch) { set((s) => ({ sel: Object.assign({}, s.sel, { [pid]: Object.assign({}, SKOS.sel(pid), patch) }) })); },
    addToCart({ pid, color, size, qty = 1 }) {
      const p = BY[pid]; if (!p || !size || !p.stock[size]) return false;
      set((s) => {
        const cart = s.cart.slice(); const i = cart.findIndex((c) => c.pid === pid && c.color === color && c.size === size);
        if (i >= 0) cart[i] = Object.assign({}, cart[i], { qty: Math.min(p.stock[size], cart[i].qty + qty) });
        else cart.push({ pid, color, size, qty });
        return { cart };
      });
      SKOS.toast({ kind: 'cart', pid, color, size });
      return true;
    },
    setQty(i, q) { set((s) => { const cart = s.cart.slice(); const it = cart[i]; if (!it) return {}; const max = BY[it.pid].stock[it.size] || 1; cart[i] = Object.assign({}, it, { qty: Math.max(1, Math.min(max, q)) }); return { cart }; }); },
    setSize(i, size) { set((s) => { const cart = s.cart.slice(); cart[i] = Object.assign({}, cart[i], { size, qty: 1 }); return { cart }; }); },
    removeAt(i) { const it = S.cart[i]; set((s) => ({ cart: s.cart.filter((_, j) => j !== i) })); SKOS.toast({ kind: 'removed', pid: it && it.pid, undo: () => set((s) => { const c = s.cart.slice(); c.splice(i, 0, it); return { cart: c }; }) }); },
    cartCount: () => S.cart.reduce((a, b) => a + b.qty, 0),
    sum: (items) => (items || S.cart).reduce((a, b) => a + priceOf(BY[b.pid]) * b.qty, 0),
    isFav: (pid) => S.favs.includes(pid),
    toggleFav(pid) { const on = !S.favs.includes(pid); set((s) => ({ favs: on ? s.favs.concat([pid]) : s.favs.filter((x) => x !== pid) })); SKOS.toast({ kind: on ? 'fav' : 'unfav', pid }); return on; },
    buyNow(item) { set({ buyNow: item }); },
    clearBuyNow() { set({ buyNow: null }); },
    checkoutItems: () => (S.buyNow ? [S.buyNow] : S.cart),
    // DEMO ONLY: no request is sent, no payment taken, number is local.
    placeOrder(form) {
      const items = SKOS.checkoutItems().slice();
      const order = { demo: true, no: 'DEMO-' + String(Date.now()).slice(-6), items, form, total: SKOS.sum(items), market: S.market, at: new Date().toISOString() };
      set((s) => ({ lastOrder: order, cart: s.buyNow ? s.cart : [], buyNow: null }));
      return order;
    },
    resetDemo() { try { localStorage.removeItem(KEY); } catch (e) {} S = Object.assign({}, DEF); save(); emit(); },
    // transient toast (not persisted)
    get toastNow() { return toast; },
    activeShell: null,
    toast(t) { toast = Object.assign({ id: Date.now(), shell: SKOS.activeShell }, t); emit(); clearTimeout(tt); tt = setTimeout(() => { toast = null; emit(); }, t.undo ? 6000 : 3200); },
    hideToast() { toast = null; emit(); },
    // navigation outside a Shell: open the clickable prototype at a route
    go(route) { location.href = 'SKOS%20Prototype.dc.html#' + route; },
    plural(n, f) { if (f.length === 1) return n + ' ' + f[0]; const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? f[0] : m >= 2 && m <= 4 && (h < 12 || h > 14) ? f[1] : f[2]); }
  };
  window.SKOS = SKOS;
})();
