// SKOS Admin · data layer.
// UI (DC screens) → SKA.api (typed ApiClient) → adapter: MockAdapter (demo, in-browser) | HttpAdapter (future SKOS backend).
// Everything MockAdapter serves is DEMO DATA. Mutations persist in localStorage so prototype flows survive reloads.
// Security notes for the real backend: session lives in an httpOnly cookie (no tokens in JS storage), every mutation
// is re-checked server-side (the mock does it too — see need()), and no payment/carrier secrets ever reach the browser.
(function () {
  if (window.SKA) return;
  const DB_KEY = 'skos-admin-db-v3', UI_KEY = 'skos-admin-ui-v1';
  const MIN = 6e4, H = 36e5, DAY = 864e5;
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /** @typedef {{id:string,sku:string,color:string,size:string,barcode:string,price:number|null,active:boolean,photo:string|null,min:number,stock:Object<string,{onHand:number,reserved:number}>}} Variant */
  /** @typedef {{id:string,sku:string,name:string,slug:string,cat:string,collections:string[],brand:string,tags:string[],short:string,description:string,price:number,salePrice:number|null,saleFrom:number|null,saleTo:number|null,cost:number,status:'draft'|'active'|'hidden'|'archived',media:{id:string,src:string,alt:string}[],attrs:Object,seo:{title:string,description:string},variants:Variant[],createdAt:number,updatedAt:number}} Product */
  /** @typedef {{id:string,type:'payment'|'refund',amount:number,method:string,status:'succeeded'|'failed'|'pending',txn:string,at:number,actor:string,comment?:string}} Payment */
  /** @typedef {{id:string,number:string,createdAt:number,source:string,customerId:string,status:string,managerId:string|null,items:{variantId:string,pid:string,name:string,sku:string,color:string,size:string,price:number,discount:number,qty:number,photo:string|null}[],delivery:Object,paymentMethod:string,payments:Payment[],history:Object[],notes:Object[],comms:Object[],adjustments:Object[],comment:string,promo:string|null}} Order */

  // ── Reference data (demo) ────────────────────────────────────────────────
  const COLORS = { black: ['Чёрный', '#1D1F1E', 'BLK'], white: ['Белый', '#FFFFFF', 'WHT'], grey: ['Серый', '#A7A9A4', 'GRY'], navy: ['Синий', '#232B3B', 'NVY'], beige: ['Бежевый', '#C9B99E', 'BEI'], ecru: ['Молочный', '#EDE6D6', 'ECR'], green: ['Зелёный', '#24392F', 'GRN'], olive: ['Оливковый', '#6B6E52', 'OLV'], graphite: ['Графит', '#3A3D3A', 'GPH'], sky: ['Голубой', '#B9CCE0', 'SKY'], brown: ['Коричневый', '#6B4E3A', 'BRN'], indigo: ['Индиго', '#3B5578', 'IND'] };
  const SIZE_SETS = { T: ['S', 'M', 'L', 'XL', 'XXL'], T7: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'], B: ['46', '48', '50', '52', '54', '56'], J: ['30', '31', '32', '33', '34', '36'], S: ['46', '48', '50', '52', '54'], O: ['ONE'] };
  const ALL_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '46', '48', '50', '52', '54', '56', '30', '31', '32', '33', '34', '36', 'ONE'];
  const CATEGORIES = [['tees', 'Футболки и поло', 'TEE'], ['shirts', 'Рубашки', 'SHR'], ['trousers', 'Брюки', 'TRS'], ['jeans', 'Джинсы', 'JNS'], ['outer', 'Куртки', 'OUT'], ['suits', 'Костюмы и пиджаки', 'SUI'], ['hoodies', 'Толстовки', 'HOD'], ['knit', 'Трикотаж', 'KNT'], ['acc', 'Аксессуары', 'ACC']].map(([id, name, code]) => ({ id, name, code }));
  const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
  const COLLECTIONS = [['new', 'New Collection'], ['ess', 'Essentials'], ['summer', 'Summer Collection'], ['autumn', 'Autumn Collection'], ['best', 'Bestsellers']].map(([id, name]) => ({ id, name }));
  const WAREHOUSES = [{ id: 'main', name: 'Основной склад', active: true }];
  const SIZE_CHARTS = {
    top: { name: 'Верх · S–3XL', cols: ['Размер', 'Обхват груди', 'Обхват талии'], rows: [['S', '92–96', '80–84'], ['M', '96–100', '84–88'], ['L', '100–104', '88–92'], ['XL', '104–108', '92–96'], ['XXL', '108–112', '96–100']] },
    bottom: { name: 'Брюки · 46–56', cols: ['Размер', 'Обхват талии', 'Обхват бёдер'], rows: [['46', '76–80', '92–96'], ['48', '80–84', '96–100'], ['50', '84–88', '100–104'], ['52', '88–92', '104–108'], ['54', '92–96', '108–112']] },
    jeans: { name: 'Джинсы · W30–36', cols: ['W', 'Обхват талии', 'Длина по шаговому'], rows: [['30', '76', '81'], ['31', '79', '81'], ['32', '81', '81'], ['33', '84', '81'], ['34', '86', '81'], ['36', '91', '81']] },
    none: { name: 'Без таблицы', cols: [], rows: [] }
  };
  const MATERIALS = { cotton: ['100% хлопок', 'Хлопок', 'Деликатная стирка при 30 °C, не отбеливать, сушить в расправленном виде'], linen: ['100% лён', 'Лён', 'Стирка при 30 °C, гладить влажным при средней температуре'], wool: ['80% шерсть, 20% полиамид', 'Шерсть', 'Только ручная стирка или химчистка, сушить горизонтально'], viscose: ['100% вискоза', 'Вискоза', 'Деликатная стирка при 30 °C, не отжимать'], synth: ['Верх: 100% полиэстер; утеплитель: полиэстер', 'Синтетика', 'Стирка при 30 °C, без кондиционера'], leather: ['Натуральная кожа', 'Кожа', 'Протирать сухой тканью, хранить вдали от тепла'] };
  const STAFF = [['st1', 'Анна Соколова', 'owner'], ['st2', 'Максим Орлов', 'admin'], ['st3', 'Екатерина Лебедева', 'orders'], ['st4', 'Сергей Кузнецов', 'warehouse'], ['st5', 'Ольга Смирнова', 'catalog'], ['st6', 'Павел Новиков', 'marketing'], ['st7', 'Ирина Васильева', 'analyst']].map(([id, name, role]) => ({ id, name, role, initials: name.split(' ').map((w) => w[0]).join('') }));
  const STAFF_BY = Object.fromEntries(STAFF.map((s) => [s.id, s]));

  // Permission model: resource → letters  v=view c=create e=edit d=delete/archive x=export a=approve. Special grants separate.
  const ROLES = {
    owner: { name: 'Владелец', en: 'Owner', grants: { '*': 'vcedxa' }, special: ['staff', 'refunds', 'prices', 'publish', 'pii', 'integrations'] },
    admin: { name: 'Администратор', en: 'Administrator', grants: { '*': 'vcedxa', staff: 'v' }, special: ['refunds', 'prices', 'publish', 'pii', 'integrations'] },
    orders: { name: 'Менеджер заказов', en: 'Order Manager', grants: { dashboard: 'v', orders: 'vcexa', returns: 'vcea', customers: 'vcex', products: 'v', inventory: 'v', logistics: 've' }, special: ['pii'] },
    catalog: { name: 'Менеджер каталога', en: 'Catalog Manager', grants: { dashboard: 'v', products: 'vcedx', inventory: 'v', content: 'vce', marketing: 'v' }, special: ['prices', 'publish'] },
    warehouse: { name: 'Менеджер склада', en: 'Warehouse Manager', grants: { dashboard: 'v', inventory: 'vcex', orders: 've', products: 'v', logistics: 'vce' }, special: [] },
    marketing: { name: 'Маркетолог', en: 'Marketing Manager', grants: { dashboard: 'v', analytics: 'v', marketing: 'vcedx', content: 'vce', products: 'v', customers: 'v' }, special: ['publish'] },
    analyst: { name: 'Аналитик', en: 'Analyst', grants: { dashboard: 'v', analytics: 'vx', orders: 'vx', products: 'vx', inventory: 'v', customers: 'v', finance: 'vx' }, special: [] }
  };
  const ROLE_USER = { owner: 'st1', admin: 'st2', orders: 'st3', warehouse: 'st4', catalog: 'st5', marketing: 'st6', analyst: 'st7' };

  const FLOW = ['new', 'confirmed', 'picking', 'ready', 'shipped', 'delivered', 'completed'];
  const ST = {
    order: { new: ['Новый', 'tint'], confirmed: ['Подтверждён', 'info'], picking: ['Комплектуется', 'warn'], ready: ['Готов к отправке', 'warn'], shipped: ['Отправлен', 'info'], delivered: ['Доставлен', 'ok'], completed: ['Завершён', 'neutral'], cancelled: ['Отменён', 'bad'], returned: ['Возвращён', 'neutral'], refunded: ['Деньги возвращены', 'neutral'] },
    payment: { pending: ['Ожидает оплаты', 'warn'], cod: ['При получении', 'neutral'], paid: ['Оплачен', 'ok'], partially_paid: ['Частично оплачен', 'warn'], failed: ['Ошибка оплаты', 'bad'], refunded: ['Возвращён', 'neutral'], partially_refunded: ['Частичный возврат', 'warn'], unpaid: ['Не оплачен', 'neutral'] },
    delivery: { not_shipped: ['Не отправлен', 'neutral'], ready: ['Ждёт передачи', 'warn'], in_transit: ['В пути', 'info'], partially_shipped: ['Частично отправлен', 'warn'], delivered: ['Вручён', 'ok'], issue: ['Проблема доставки', 'bad'], cancelled: ['Отменена', 'neutral'] },
    product: { active: ['Активен', 'ok'], draft: ['Черновик', 'neutral'], hidden: ['Скрыт', 'warn'], archived: ['В архиве', 'neutral'] },
    stock: { in: ['В наличии', 'ok'], low: ['Мало', 'warn'], out: ['Нет в наличии', 'bad'] },
    segment: { new: ['Новый', 'tint'], regular: ['Постоянный', 'info'], vip: ['VIP', 'ok'], frequent: ['Часто покупает', 'info'], inactive: ['Неактивный', 'neutral'], none: ['Без заказов', 'neutral'] },
    ret: { new: ['Новая заявка', 'tint'], review: ['На рассмотрении', 'warn'], approved: ['Одобрена', 'info'], rejected: ['Отклонена', 'bad'], awaiting: ['Ожидается товар', 'warn'], received: ['Товар получен', 'info'], done: ['Завершена', 'neutral'] }
  };
  const DELIVERY_METHODS = { courier: ['Курьер', 390], pickup: ['Пункт выдачи', 290], post: ['Почта', 350] };
  const PAY_METHODS = { card: 'Банковская карта онлайн', sbp: 'СБП', cod: 'Оплата при получении' };
  const MOVE_TYPES = { receipt: 'Приёмка', add: 'Приход', remove: 'Списание', set: 'Инвентаризация', ship: 'Отгрузка', return: 'Возврат на склад', initial: 'Начальный остаток' };
  const REASONS = ['Приёмка поставки', 'Инвентаризация', 'Брак', 'Возврат на склад', 'Ошибка учёта', 'Пересорт', 'Другое'];

  const tr = (s) => s.toLowerCase().split('').map((c) => ({ а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' }[c] ?? c)).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // ── Demo data generator (seeded → identical on every machine) ───────────
  function generate() {
    let sd = 20261009;
    const rnd = () => (sd = (sd * 48271) % 2147483647) / 2147483647;
    const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const T0 = today0(), NOW = Date.now();
    const PT = [
      ['Футболка SKOS Basic', 'tees', 1990, 560, 'T', ['black', 'white', 'grey', 'beige'], [], 0, 'active', ['ess', 'best'], 'cotton'],
      ['Футболка оверсайз', 'tees', 2490, 720, 'T7', ['ecru', 'graphite', 'olive'], [], 0, 'active', ['new'], 'cotton'],
      ['Футболка с карманом', 'tees', 2290, 650, 'T', ['white', 'navy', 'green'], [], 1990, 'active', ['summer'], 'cotton'],
      ['Лонгслив хлопковый', 'tees', 2790, 800, 'T', ['black', 'ecru', 'grey'], [], 0, 'active', ['autumn'], 'cotton'],
      ['Поло пике', 'tees', 3490, 980, 'T', ['ecru', 'beige', 'white'], ['c1', 'hp1', 'pm'], 0, 'active', ['new', 'best'], 'cotton'],
      ['Поло трикотажное', 'tees', 3290, 950, 'T', ['navy', 'white', 'green'], ['c6', 'pr3'], 0, 'active', ['new'], 'cotton'],
      ['Поло с длинным рукавом', 'tees', 3790, 1100, 'T', ['graphite', 'beige'], [], 0, 'draft', [], 'cotton'],
      ['Футболка хенли', 'tees', 2590, 740, 'T', ['ecru', 'navy'], [], 0, 'hidden', [], 'cotton'],
      ['Рубашка оксфорд', 'shirts', 4490, 1350, 'T7', ['sky', 'white'], ['c3', 'hp2', 'pr1'], 0, 'active', ['ess', 'best'], 'cotton'],
      ['Рубашка льняная', 'shirts', 4990, 1500, 'T', ['green', 'white', 'beige'], ['c2', 'pr4', 'hp4'], 0, 'active', ['summer', 'new'], 'linen'],
      ['Рубашка из вискозы', 'shirts', 4290, 1250, 'T', ['navy'], ['hc5'], 3490, 'active', ['summer'], 'viscose'],
      ['Рубашка вельветовая', 'shirts', 4790, 1450, 'T', ['brown', 'olive', 'beige'], [], 0, 'active', ['autumn'], 'cotton'],
      ['Рубашка джинсовая', 'shirts', 4590, 1380, 'T', ['indigo', 'sky'], [], 0, 'active', [], 'cotton'],
      ['Рубашка в полоску', 'shirts', 3990, 1200, 'T', ['sky', 'white'], [], 0, 'active', [], 'cotton'],
      ['Рубашка-овершот', 'shirts', 5490, 1650, 'T', ['olive', 'graphite'], [], 0, 'draft', ['autumn'], 'wool'],
      ['Брюки чинос', 'trousers', 4990, 1500, 'B', ['beige', 'graphite', 'olive'], ['c4', 'hp3', 'pr2'], 0, 'active', ['ess', 'best'], 'cotton'],
      ['Брюки со стрелками', 'trousers', 5990, 1800, 'B', ['graphite', 'navy'], [], 0, 'active', [], 'wool'],
      ['Брюки карго', 'trousers', 5490, 1600, 'B', ['olive', 'black', 'beige'], [], 4490, 'active', ['new'], 'cotton'],
      ['Брюки льняные', 'trousers', 5290, 1580, 'B', ['ecru', 'beige'], [], 0, 'active', ['summer'], 'linen'],
      ['Брюки на кулиске', 'trousers', 4490, 1300, 'B', ['graphite', 'navy'], [], 0, 'active', [], 'cotton'],
      ['Шорты чинос', 'trousers', 3290, 950, 'B', ['beige', 'navy', 'olive'], [], 2490, 'archived', ['summer'], 'cotton'],
      ['Джинсы прямые', 'jeans', 5490, 1700, 'J', ['indigo', 'graphite'], ['c7'], 0, 'active', ['ess'], 'cotton'],
      ['Джинсы слим', 'jeans', 5290, 1650, 'J', ['indigo', 'black'], [], 0, 'active', [], 'cotton'],
      ['Джинсы свободного кроя', 'jeans', 5790, 1750, 'J', ['sky', 'indigo'], [], 0, 'active', ['new'], 'cotton'],
      ['Джинсы чёрные', 'jeans', 5490, 1700, 'J', ['black'], [], 0, 'active', [], 'cotton'],
      ['Куртка-рубашка', 'outer', 7990, 2400, 'T', ['olive', 'navy'], ['c9'], 0, 'active', ['new', 'autumn'], 'cotton'],
      ['Бомбер', 'outer', 8990, 2700, 'T', ['black', 'olive'], [], 0, 'active', ['autumn'], 'synth'],
      ['Тренч', 'outer', 12990, 3900, 'T', ['beige', 'graphite'], [], 0, 'active', ['autumn'], 'cotton'],
      ['Пуховик', 'outer', 15990, 4800, 'T7', ['black', 'navy'], [], 0, 'active', [], 'synth'],
      ['Ветровка', 'outer', 6990, 2100, 'T', ['olive', 'black'], [], 5490, 'active', ['summer'], 'synth'],
      ['Пальто шерстяное', 'outer', 18990, 5700, 'T', ['graphite', 'beige'], [], 0, 'draft', ['autumn'], 'wool'],
      ['Пиджак шерстяной', 'suits', 12990, 3900, 'S', ['black', 'beige'], ['c5'], 0, 'active', ['new'], 'wool'],
      ['Костюм классический', 'suits', 24990, 7500, 'S', ['navy', 'graphite'], ['hc1'], 0, 'active', ['ess'], 'wool'],
      ['Пиджак льняной', 'suits', 10990, 3300, 'S', ['beige', 'ecru'], [], 8990, 'active', ['summer'], 'linen'],
      ['Жилет', 'suits', 5990, 1800, 'S', ['graphite', 'navy'], [], 0, 'active', [], 'wool'],
      ['Костюм летний', 'suits', 21990, 6600, 'S', ['beige', 'sky'], [], 0, 'hidden', ['summer'], 'linen'],
      ['Худи базовое', 'hoodies', 4490, 1350, 'T7', ['grey', 'black', 'green'], [], 0, 'active', ['ess', 'best'], 'cotton'],
      ['Свитшот', 'hoodies', 3990, 1200, 'T', ['grey', 'ecru', 'navy'], [], 0, 'active', ['ess'], 'cotton'],
      ['Худи на молнии', 'hoodies', 4990, 1500, 'T', ['graphite', 'olive'], [], 0, 'active', [], 'cotton'],
      ['Свитшот с вышивкой', 'hoodies', 4290, 1300, 'T', ['ecru', 'green'], [], 0, 'active', ['new'], 'cotton'],
      ['Джемпер мерино', 'knit', 6490, 1950, 'T', ['green', 'beige', 'grey'], ['c8'], 0, 'active', ['new', 'autumn'], 'wool'],
      ['Кардиган', 'knit', 6990, 2100, 'T', ['beige', 'ecru'], ['hc4'], 5990, 'active', ['autumn'], 'wool'],
      ['Водолазка', 'knit', 3990, 1200, 'T', ['black', 'ecru', 'graphite'], [], 0, 'active', ['ess'], 'wool'],
      ['Свитер крупной вязки', 'knit', 7490, 2250, 'T', ['ecru', 'grey'], [], 0, 'active', ['autumn'], 'wool'],
      ['Поло трикотажное с длинным рукавом', 'knit', 5490, 1650, 'T', ['navy', 'brown'], [], 0, 'active', [], 'wool'],
      ['Ремень кожаный', 'acc', 2990, 900, ['90', '95', '100', '105'], ['brown', 'black'], [], 0, 'active', ['ess'], 'leather'],
      ['Шарф шерстяной', 'acc', 2790, 840, 'O', ['beige', 'grey', 'green'], [], 0, 'active', ['autumn'], 'wool'],
      ['Шапка бини', 'acc', 1790, 540, 'O', ['black', 'grey', 'olive'], [], 0, 'active', ['autumn'], 'wool'],
      ['Носки, 3 пары', 'acc', 990, 300, 'O', ['black', 'white'], [], 0, 'active', ['ess', 'best'], 'cotton'],
      ['Сумка-шоппер', 'acc', 1990, 600, 'O', ['ecru', 'black'], [], 0, 'active', [], 'cotton']
    ];
    const products = PT.map(([name, cat, price, cost, sz, colors, photos, sale, status, cols, mat], i) => {
      const id = 'p' + (1001 + i), sku = CAT[cat].code + '-' + String(i + 1).padStart(3, '0');
      const sizes = Array.isArray(sz) ? sz : SIZE_SETS[sz];
      const variants = [];
      colors.forEach((c) => sizes.forEach((s) => {
        const r = rnd(), onHand = status === 'draft' ? 0 : r < 0.05 ? 0 : r < 0.13 ? int(1, 3) : int(5, 22);
        variants.push({ id: id + '-' + COLORS[c][2] + '-' + s, sku: sku + '-' + COLORS[c][2] + '-' + s, color: c, size: s, barcode: '2' + String(int(10000000, 99999999)) + String(int(1000, 9999)), price: null, active: true, photo: null, min: cat === 'acc' ? 2 : 3, stock: { main: { onHand, reserved: 0 } } });
      }));
      if (i === 0) [['black', 'M', 12], ['black', 'L', 8], ['white', 'M', 5], ['white', 'L', 0]].forEach(([c, s, n]) => { const v = variants.find((x) => x.color === c && x.size === s); v.stock.main.onHand = n; });
      const m = MATERIALS[mat], upd = NOW - int(1, 40) * DAY - int(0, 600) * MIN;
      return {
        id, sku, name, slug: tr(name), cat, collections: cols, brand: 'SKOS', tags: [],
        short: name + ' из линейки SKOS — базовая вещь на каждый день.', description: 'Демо-описание. Замените текстом о крое, ткани и сочетаниях.',
        price, salePrice: sale || null, saleFrom: sale ? T0 - 5 * DAY : null, saleTo: sale ? T0 + 20 * DAY : null, cost, status,
        media: photos.map((k, j) => ({ id: id + '-m' + j, src: 'photos/' + k + '.png', alt: name + ' — фото ' + (j + 1) })),
        attrs: { composition: m[0], material: m[1], fit: cat === 'suits' ? 'Slim' : i === 1 || i === 23 ? 'Oversize' : 'Regular', season: cols.includes('summer') ? 'Весна–лето' : cols.includes('autumn') ? 'Осень–зима' : 'Всесезон', country: '', care: m[2], sizeChart: sz === 'J' ? 'jeans' : sz === 'B' || sz === 'S' ? (cat === 'suits' ? 'bottom' : 'bottom') : sz === 'O' || Array.isArray(sz) ? 'none' : 'top' },
        seo: { title: name + ' — купить в SKOS', description: name + ' в интернет-магазине SKOS. Доставка по России.' },
        variants, createdAt: upd - int(10, 200) * DAY, updatedAt: upd
      };
    });
    const PBY = Object.fromEntries(products.map((p) => [p.id, p]));
    const NAMES = ['Алексей Морозов', 'Дмитрий Волков', 'Иван Соколов', 'Михаил Белов', 'Андрей Зайцев', 'Сергей Голубев', 'Никита Виноградов', 'Артём Богданов', 'Егор Воробьёв', 'Кирилл Фёдоров', 'Роман Михайлов', 'Максим Беляев', 'Илья Тарасов', 'Павел Комаров', 'Тимур Абдуллаев', 'Глеб Орехов', 'Олег Киселёв', 'Денис Макаров', 'Антон Андреев', 'Владимир Ковалёв', 'Евгений Ильин', 'Марк Гусев', 'Лев Титов', 'Фёдор Кузьмин', 'Ярослав Кудрявцев', 'Мария Баранова', 'Елена Куликова', 'Ольга Алексеева', 'Руслан Сафин', 'Григорий Поляков', 'Станислав Ершов', 'Вадим Никитин'];
    const CITIES = ['Москва', 'Москва', 'Санкт-Петербург', 'Казань', 'Екатеринбург', 'Новосибирск', 'Нижний Новгород', 'Краснодар', 'Самара'];
    const STREETS = ['ул. Садовая', 'ул. Лесная', 'пр-т Мира', 'ул. Школьная', 'ул. Набережная', 'ул. Центральная', 'ул. Полевая', 'ул. Молодёжная'];
    const customers = NAMES.map((name, i) => {
      const [f, l] = name.split(' ');
      return { id: 'c' + (101 + i), name, phone: '+7 9' + int(10, 99) + ' ' + int(100, 999) + '-' + String(int(10, 99)) + '-' + String(int(10, 99)), email: tr(f)[0] + '.' + tr(l) + '@example.com', addresses: [{ city: pick(CITIES), line: pick(STREETS) + ', д. ' + int(2, 60) + ', кв. ' + int(1, 180) }], registeredAt: NOW - int(20, 420) * DAY, consent: { email: rnd() < 0.6, sms: rnd() < 0.35 }, notes: [], comms: [] };
    });
    customers[0].notes.push({ at: NOW - 40 * DAY, actor: 'st3', text: 'Предпочитает доставку курьером после 19:00.' });
    const orders = [], movements = [], audit = [], returnsList = [];
    const active = products.filter((p) => p.status === 'active');
    const N = 48;
    const times = Array.from({ length: N }, (_, k) => k < 4 ? Math.max(T0 + 5 * MIN, NOW - int(15, 420) * MIN) : k < 7 ? T0 - DAY + int(9, 21) * H + int(0, 59) * MIN : T0 - Math.floor(2 + Math.pow(rnd(), 1.5) * 98) * DAY + int(9, 22) * H + int(0, 59) * MIN).sort((a, b) => a - b);
    times.forEach((at, k) => {
      const d = Math.floor((T0 + DAY - 1 - at) / DAY);
      const cust = customers[Math.floor(Math.pow(rnd(), 1.7) * customers.length)];
      const nItems = 1 + (rnd() < 0.45 ? 1 : 0) + (rnd() < 0.18 ? 1 : 0), promo = rnd() < 0.2 ? 'WELCOME10' : null;
      const items = [];
      for (let j = 0; j < nItems; j++) {
        const p = pick(active), v = pick(p.variants), price = p.salePrice || p.price, qty = rnd() < 0.15 ? 2 : 1;
        items.push({ variantId: v.id, pid: p.id, name: p.name, sku: v.sku, color: v.color, size: v.size, price, discount: promo ? Math.round(price * qty * 0.1) : 0, qty, photo: p.media[0] ? p.media[0].src : null });
      }
      let status;
      const r = rnd();
      if (d === 0) status = 'new'; else if (d === 1) status = r < 0.5 ? 'new' : 'confirmed';
      else if (d <= 3) status = r < 0.3 ? 'confirmed' : r < 0.65 ? 'picking' : 'ready';
      else if (d <= 6) status = r < 0.35 ? 'ready' : 'shipped';
      else if (d <= 12) status = r < 0.45 ? 'shipped' : 'delivered';
      else status = r < 0.86 ? 'completed' : 'cancelled';
      const pm = rnd() < 0.55 ? 'card' : rnd() < 0.6 ? 'sbp' : 'cod';
      const dm = pick(['courier', 'courier', 'pickup', 'pickup', 'post']);
      const sub = sum(items, (x) => x.price * x.qty - x.discount);
      const city = cust.addresses[0].city;
      const o = {
        id: 'o' + (10181 + k), number: 'SK-' + (10181 + k), createdAt: at, source: rnd() < 0.82 ? 'site' : rnd() < 0.5 ? 'phone' : 'manual', customerId: cust.id, status,
        managerId: status === 'new' ? (rnd() < 0.3 ? 'st3' : null) : pick(['st3', 'st3', 'st2']),
        items, promo, comment: rnd() < 0.3 ? pick(['Позвоните за час до доставки', 'Нужна подарочная упаковка', 'Можно оставить у двери', 'Примерка при получении']) : '',
        delivery: { method: dm, carrier: dm === 'post' ? 'Почта России' : dm === 'pickup' ? 'СДЭК' : pick(['СДЭК', 'Собственная курьерская служба']), price: sub >= 10000 ? 0 : DELIVERY_METHODS[dm][1], recipient: cust.name, phone: cust.phone, address: dm === 'pickup' ? city + ', пункт выдачи СДЭК (демо-адрес)' : city + ', ' + cust.addresses[0].line, tracking: '', etaFrom: at + 2 * DAY, etaTo: at + 5 * DAY, status: 'not_shipped', weight: 0.4 * items.length },
        paymentMethod: pm, payments: [], history: [{ at, actor: 'customer', type: 'created', text: 'Заказ создан на сайте' }], notes: [], comms: [], adjustments: []
      };
      const total = sub + o.delivery.price;
      const pay = (amount, when, st = 'succeeded') => o.payments.push({ id: 'pay' + o.id + o.payments.length, type: 'payment', amount, method: pm, status: st, txn: 'demo_' + Math.floor(rnd() * 1e12).toString(16), at: when, actor: 'system' });
      if (pm !== 'cod' && !(status === 'new' && rnd() < 0.2)) pay(total, at + 2 * MIN);
      let t = at;
      const steps = FLOW.slice(1, FLOW.indexOf(status === 'cancelled' ? 'new' : status) + 1);
      steps.forEach((s) => { t += int(2, 20) * H; o.history.push({ at: Math.min(t, NOW - MIN), actor: o.managerId || 'st3', type: 'status', from: null, to: s, text: 'Статус: ' + ST.order[s][0] }); });
      if (status === 'cancelled') { o.history.push({ at: at + 5 * H, actor: 'st3', type: 'status', to: 'cancelled', text: 'Статус: Отменён · клиент отказался' }); if (o.payments.some((p) => p.status === 'succeeded')) o.payments.push({ id: 'pay' + o.id + 'r', type: 'refund', amount: total, method: pm, status: 'succeeded', txn: 'demo_' + Math.floor(rnd() * 1e12).toString(16), at: at + 6 * H, actor: 'st2', comment: 'Возврат при отмене' }); }
      if (pm === 'cod' && (status === 'delivered' || status === 'completed')) pay(total, at + 3 * DAY);
      if (['shipped', 'delivered', 'completed'].includes(status)) o.delivery.tracking = 'DEMO' + int(10000000, 99999999);
      o.delivery.status = { new: 'not_shipped', confirmed: 'not_shipped', picking: 'not_shipped', ready: 'ready', shipped: 'in_transit', delivered: 'delivered', completed: 'delivered', cancelled: 'cancelled' }[status];
      orders.push(o);
    });
    // scripted edge cases so every state is visible
    const shipped = orders.filter((o) => o.status === 'shipped');
    if (shipped[0]) { shipped[0].delivery.status = 'issue'; shipped[0].history.push({ at: NOW - 5 * H, actor: 'system', type: 'shipping', text: 'Служба доставки: адрес не найден (демо-событие)' }); }
    if (shipped[1]) { shipped[1].delivery.status = 'partially_shipped'; shipped[1].notes.push({ at: NOW - 30 * H, actor: 'st4', text: 'Вторая позиция придёт со следующей поставкой — отправим отдельно.' }); }
    orders.filter((o) => ['new', 'confirmed'].includes(o.status) && o.paymentMethod !== 'cod').slice(-2).forEach((o, i) => { const amt = sum(o.items, (x) => x.price * x.qty - x.discount) + o.delivery.price; o.payments = [{ id: 'pay' + o.id + 'f', type: 'payment', amount: amt, method: o.paymentMethod, status: 'failed', txn: 'demo_fail_' + o.id, at: o.createdAt + 2 * MIN, actor: 'system', comment: i ? 'Недостаточно средств (демо)' : 'Отклонено банком-эмитентом (демо)' }]; o.history.push({ at: o.createdAt + 2 * MIN, actor: 'system', type: 'payment', text: 'Платёж отклонён провайдером (демо-событие)' }); });
    const openPaid = orders.find((o) => ['confirmed', 'picking'].includes(o.status) && o.paymentMethod !== 'cod' && o.payments.length === 1 && o.payments[0].status === 'succeeded');
    if (openPaid) { const p0 = openPaid.payments[0]; p0.amount = Math.round(p0.amount / 2); openPaid.notes.push({ at: openPaid.createdAt + 2 * H, actor: 'st3', text: 'Клиент оплатил половину, остаток — при получении.' }); }
    const done = orders.filter((o) => o.status === 'completed');
    if (done[2]) { const o = done[2], it = o.items[0]; o.payments.push({ id: 'pay' + o.id + 'pr', type: 'refund', amount: it.price - it.discount, method: o.paymentMethod, status: 'succeeded', txn: 'demo_rf' + o.id, at: o.createdAt + 9 * DAY, actor: 'st2', comment: 'Частичный возврат: ' + it.name + ', ' + it.size }); o.history.push({ at: o.createdAt + 9 * DAY, actor: 'st2', type: 'payment', text: 'Частичный возврат средств' }); }
    orders.forEach((o, i) => { if (i % 4 === 1 && o.status !== 'new') o.notes.push({ at: o.createdAt + 3 * H, actor: o.managerId || 'st3', text: pick(['Клиент подтвердил по телефону.', 'Проверить размер перед упаковкой.', 'Упаковать без ценников — подарок.']) }); if (o.comment || i % 5 === 0) o.comms.push({ at: o.createdAt + 10 * MIN, channel: 'email', text: 'Письмо «Заказ принят» — шаблон (отправка не подключена, запись демонстрационная)' }); });
    // reserves for open orders; keep on-hand ≥ reserved
    orders.filter((o) => ['new', 'confirmed', 'picking', 'ready'].includes(o.status)).forEach((o) => o.items.forEach((it) => { const v = PBY[it.pid].variants.find((x) => x.id === it.variantId); v.stock.main.reserved += it.qty; if (v.stock.main.onHand < v.stock.main.reserved) v.stock.main.onHand = v.stock.main.reserved + int(0, 2); }));
    customers.forEach((c) => { const first = orders.find((o) => o.customerId === c.id); if (first && c.registeredAt > first.createdAt) c.registeredAt = first.createdAt - int(0, 30) * DAY - H; });
    // returns
    const ret = orders.filter((o) => o.status === 'completed' || o.status === 'delivered').slice(-8);
    ['new', 'new', 'review', 'approved', 'awaiting', 'done'].forEach((s, i) => { const o = ret[i]; if (!o) return; returnsList.push({ id: 'R-' + (501 + i), orderId: o.id, customerId: o.customerId, type: i % 3 === 1 ? 'exchange' : 'return', status: s, reason: pick(['Не подошёл размер', 'Не подошёл цвет', 'Брак', 'Передумал']), items: [{ variantId: o.items[0].variantId, qty: 1 }], createdAt: s === 'new' ? NOW - int(1, 20) * H : o.createdAt + int(6, 12) * DAY }); });
    // seeded movements + audit
    active.slice(0, 10).forEach((p, i) => { const v = p.variants[i % p.variants.length]; movements.push({ id: 'mv' + i, at: NOW - (i + 2) * DAY, variantId: v.id, pid: p.id, wh: 'main', type: i % 3 === 2 ? 'set' : 'receipt', delta: i % 3 === 2 ? -1 : int(5, 20), before: 0, after: v.stock.main.onHand, reason: i % 3 === 2 ? 'Инвентаризация' : 'Приёмка поставки', comment: i % 3 === 2 ? 'Пересчёт стеллажа B' : 'Поставка №' + (240 + i) + ' (демо)', actor: 'st4' }); });
    [['st5', 'product', 'Изменена цена товара', 'Рубашка из вискозы', [['Цена по акции', '—', '3 490 ₽']], 8], ['st1', 'staff', 'Добавлен сотрудник', 'Ирина Васильева', [['Роль', '—', 'Аналитик']], 12], ['st3', 'order', 'Изменён статус заказа', orders[20].number, [['Статус', 'Подтверждён', 'Комплектуется']], 3], ['st4', 'inventory', 'Скорректированы остатки', 'Брюки чинос · BEI · 48', [['Остаток', '7', '6']], 2], ['st2', 'payment', 'Выполнен возврат средств', done[2] ? done[2].number : '', [['Сумма', '—', 'частичный']], 6], ['st6', 'settings', 'Изменены настройки сайта', 'Главная страница', [['Hero-баннер', 'Лето', 'Осень']], 1]].forEach(([actor, type, action, object, changes, dd], i) => audit.push({ id: 'au' + i, at: NOW - dd * DAY - i * H, actor, type, action, object, changes: changes.map(([field, from, to]) => ({ field, from, to })), result: 'ok', sensitive: ['payment', 'staff', 'settings'].includes(type) }));
    audit.sort((a, b) => b.at - a.at);
    return { v: 1, t0: T0, products, customers, orders, returns: returnsList, movements, audit, readNotes: [], reviewsPending: 4 };
  }

  // ── Persistence (with day-shift so "today" keeps its orders on later visits) ─
  const DATE_KEYS = new Set(['at', 'createdAt', 'updatedAt', 'registeredAt', 'saleFrom', 'saleTo', 'etaFrom', 'etaTo']);
  const shift = (o, d) => { if (Array.isArray(o)) o.forEach((x) => shift(x, d)); else if (o && typeof o === 'object') for (const k in o) { if (DATE_KEYS.has(k) && typeof o[k] === 'number') o[k] += d; else if (typeof o[k] === 'object') shift(o[k], d); } };
  function loadDB() {
    try { const raw = JSON.parse(localStorage.getItem(DB_KEY)); if (raw && raw.v === 1) { const d = today0() - raw.t0; if (d) { shift(raw, d); raw.t0 = today0(); } return raw; } } catch (e) {}
    return generate();
  }
  let DB = loadDB();
  DB.products.forEach((p) => p.customColors && Object.assign(COLORS, p.customColors));
  const save = () => { try { localStorage.setItem(DB_KEY, JSON.stringify(DB)); } catch (e) { console.warn('SKOS admin demo: storage full', e); } };

  // ── UI state + event bus ─────────────────────────────────────────────────
  const UI_DEF = { theme: 'light', collapsed: false, role: 'owner', failApi: false, slow: false, groups: {}, orderCols: { date: true, customer: true, items: true, total: true, payment: true, status: true, delivery: true, method: false, manager: true } };
  let UI = Object.assign({}, UI_DEF); try { UI = Object.assign({}, UI_DEF, JSON.parse(localStorage.getItem(UI_KEY) || '{}')); } catch (e) {}
  const subs = {};
  const on = (ev, f) => { (subs[ev] = subs[ev] || new Set()).add(f); return () => subs[ev].delete(f); };
  const emit = (ev, data) => (subs[ev] || []).forEach((f) => { try { f(data); } catch (e) { console.error(e); } });

  // ── Permissions (UI hint only — the server is the authority) ────────────
  const can = (perm, role) => {
    const R = ROLES[role || UI.role]; if (!R) return false;
    const [res, act] = perm.split('.');
    if (!act) return R.special.includes(res);
    const letters = { view: 'v', create: 'c', edit: 'e', delete: 'd', export: 'x', approve: 'a' }[act] || act;
    const g = R.grants[res] != null ? R.grants[res] : R.grants['*'] || '';
    return g.includes(letters);
  };
  const me = () => STAFF_BY[ROLE_USER[UI.role]];

  // ── Mock server ───────────────────────────────────────────────────────────
  class ApiError extends Error { constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; } }
  const need = (perm) => { if (!can(perm)) throw new ApiError(403, 'Недостаточно прав: ' + perm); };
  const findP = (id) => { const p = DB.products.find((x) => x.id === id); if (!p) throw new ApiError(404, 'Товар не найден'); return p; };
  const findO = (id) => { const o = DB.orders.find((x) => x.id === id || x.number === id); if (!o) throw new ApiError(404, 'Заказ не найден'); return o; };
  const findV = (vid) => { for (const p of DB.products) { const v = p.variants.find((x) => x.id === vid); if (v) return [p, v]; } throw new ApiError(404, 'Вариант не найден'); };
  const st = (v) => v.stock.main || (v.stock.main = { onHand: 0, reserved: 0 });
  const avail = (v) => sum(Object.values(v.stock), (s) => s.onHand - s.reserved);
  const vState = (v) => { const a = avail(v); return a <= 0 ? 'out' : a <= v.min ? 'low' : 'in'; };
  const totals = (o) => { const subtotal = sum(o.items, (x) => x.price * x.qty), discount = sum(o.items, (x) => x.discount); const total = subtotal - discount + (o.delivery.price || 0); const ok = o.payments.filter((p) => p.status === 'succeeded'); const paidIn = sum(ok.filter((p) => p.type === 'payment'), (p) => p.amount), refunded = sum(ok.filter((p) => p.type === 'refund'), (p) => p.amount); return { subtotal, discount, delivery: o.delivery.price || 0, total, paidIn, refunded, net: paidIn - refunded, due: Math.max(0, total - paidIn), over: Math.max(0, paidIn - refunded - total) }; };
  const payStatus = (o) => { const t = totals(o); if (t.refunded > 0) return t.refunded >= t.paidIn ? 'refunded' : 'partially_refunded'; if (t.paidIn >= t.total && t.paidIn > 0) return 'paid'; if (t.paidIn > 0) return 'partially_paid'; if (o.payments.some((p) => p.status === 'failed')) return 'failed'; if (o.status === 'cancelled') return 'unpaid'; if (o.paymentMethod === 'cod') return 'cod'; return 'pending'; };
  const pState = (p) => { const vs = p.variants.filter((v) => v.active); const a = sum(vs, avail); if (a <= 0) return 'out'; return vs.some((v) => avail(v) <= v.min) ? 'low' : 'in'; };
  const custStats = (c) => { const os = DB.orders.filter((o) => o.customerId === c.id && o.status !== 'cancelled'); const spent = sum(os, (o) => totals(o).net); const last = os.length ? Math.max(...os.map((o) => o.createdAt)) : null; const now = Date.now(); let seg = 'none'; if (os.length) { if (spent >= 60000) seg = 'vip'; else if (os.length >= 4) seg = 'frequent'; else if (os.length >= 2) seg = 'regular'; else seg = 'new'; if (last && now - last > 90 * DAY && seg !== 'vip') seg = 'inactive'; } return { orders: os.length, spent, avg: os.length ? Math.round(spent / os.length) : 0, lastOrderAt: last, segment: seg }; };
  const productRow = (p) => { const vs = p.variants; return { id: p.id, sku: p.sku, name: p.name, cat: p.cat, collections: p.collections, featured: !!p.featured, catName: (CAT[p.cat] || {}).name || '—', price: p.price, salePrice: p.salePrice, status: p.status, updatedAt: p.updatedAt, photo: p.media[0] ? p.media[0].src : null, variants: vs.length, colors: [...new Set(vs.map((v) => v.color))], onHand: sum(vs, (v) => st(v).onHand), reserved: sum(vs, (v) => st(v).reserved), available: sum(vs, avail), lowCount: vs.filter((v) => v.active && avail(v) <= v.min).length, stock: pState(p) }; };
  const orderRow = (o) => { const c = DB.customers.find((x) => x.id === o.customerId) || {}; const t = totals(o); return { id: o.id, number: o.number, createdAt: o.createdAt, customerId: c.id, customer: c.name, phone: c.phone, items: sum(o.items, (x) => x.qty), total: t.total, payment: payStatus(o), status: o.status, delivery: o.delivery.status, method: o.delivery.method, carrier: o.delivery.carrier, managerId: o.managerId, manager: o.managerId ? STAFF_BY[o.managerId].name : null, source: o.source }; };
  const device = (() => { const u = navigator.userAgent; return (/Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Браузер') + ' · ' + (/Mac/.test(u) ? 'macOS' : /Win/.test(u) ? 'Windows' : /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : 'ОС'); })();
  const audit = (type, action, object, changes, extra) => { DB.audit.unshift(Object.assign({ id: uid('au'), at: Date.now(), actor: me().id, device, ip: 'скрыт в демо', type, action, object, changes: changes || [], result: 'ok', sensitive: ['payment', 'staff', 'settings', 'customer'].includes(type) }, extra)); };
  const page = (rows, q) => { const ps = Math.min(1000, +q.pageSize || 20), total = rows.length, pages = Math.max(1, Math.ceil(total / ps)), pg = Math.min(pages, Math.max(1, +q.page || 1)); return { items: rows.slice((pg - 1) * ps, pg * ps), total, page: pg, pageSize: ps, pages }; };
  const textHit = (q, ...vals) => { if (!q) return true; const s = q.toLowerCase().trim(), digits = s.replace(/\D/g, ''); return vals.some((v) => v && (String(v).toLowerCase().includes(s) || (digits.length >= 3 && String(v).replace(/\D/g, '').includes(digits)))); };
  const periodRange = (q) => {
    const T0 = today0(); const mk = (a, b, unit) => ({ a, b, unit });
    if (q.period === 'today') return mk(T0, T0 + DAY, 'hour'); if (q.period === 'yesterday') return mk(T0 - DAY, T0, 'hour');
    if (q.period === '30d') return mk(T0 - 29 * DAY, T0 + DAY, 'day'); if (q.period === '90d') return mk(T0 - 89 * DAY, T0 + DAY, 'week');
    if (q.period === 'custom' && q.from && q.to) { const a = new Date(q.from).setHours(0, 0, 0, 0), b = new Date(q.to).setHours(0, 0, 0, 0) + DAY; const days = (b - a) / DAY; return mk(a, b, days <= 1 ? 'hour' : days > 45 ? 'week' : 'day'); }
    if (q.period === 'all') return mk(0, T0 + DAY, 'day');
    return mk(T0 - 6 * DAY, T0 + DAY, 'day');
  };
  const reserve = (o, sign) => o.items.forEach((it) => { try { const [, v] = findV(it.variantId); st(v).reserved = Math.max(0, st(v).reserved + sign * it.qty); } catch (e) {} });

  const routes = [
    ['GET', '/auth/me', () => ({ user: me(), role: UI.role, roleName: ROLES[UI.role].name })],
    ['GET', '/meta', () => ({ colors: COLORS, sizes: ALL_SIZES, sizeSets: SIZE_SETS, categories: CATEGORIES, collections: COLLECTIONS, warehouses: WAREHOUSES, staff: STAFF, sizeCharts: SIZE_CHARTS, reasons: REASONS, deliveryMethods: DELIVERY_METHODS, payMethods: PAY_METHODS })],
    ['GET', '/dashboard', (p, q) => {
      need('dashboard.view');
      const R = periodRange(q), len = R.b - R.a, P = { a: R.a - len, b: R.a }, inR = (t, r) => t >= r.a && t < r.b;
      const pays = DB.orders.flatMap((o) => o.payments.filter((x) => x.status === 'succeeded').map((x) => Object.assign({ oid: o.id }, x)));
      const rev = (r) => sum(pays.filter((x) => inR(x.at, r)), (x) => (x.type === 'refund' ? -x.amount : x.amount));
      const paidOrders = (r) => new Set(pays.filter((x) => x.type === 'payment' && inR(x.at, r)).map((x) => x.oid)).size;
      const ords = (r) => DB.orders.filter((o) => inR(o.createdAt, r));
      const rets = (r) => DB.returns.filter((x) => inR(x.createdAt, r)).length;
      const kp = (cur, prev) => ({ value: cur, prev, delta: prev ? (cur - prev) / prev : null });
      const revC = rev(R), revP = rev(P), avgC = paidOrders(R) ? Math.round(revC / paidOrders(R)) : 0, avgP = paidOrders(P) ? Math.round(revP / paidOrders(P)) : 0;
      const lowVariants = DB.products.filter((x) => x.status === 'active').flatMap((x) => x.variants.filter((v) => v.active && avail(v) <= v.min));
      const step = R.unit === 'hour' ? H : R.unit === 'week' ? 7 * DAY : DAY, buckets = [];
      for (let t = R.a; t < R.b; t += step) buckets.push({ a: t, b: Math.min(R.b, t + step) });
      const series = buckets.map((bk) => ({ at: bk.a, revenue: rev(bk), orders: ords(bk).length }));
      const live = ords(R).filter((o) => o.status !== 'cancelled');
      const byCat = {}, byProd = {};
      live.forEach((o) => o.items.forEach((it) => { const p = DB.products.find((x) => x.id === it.pid); const v = it.price * it.qty - it.discount; if (p) byCat[p.cat] = (byCat[p.cat] || 0) + v; const b = byProd[it.pid] || (byProd[it.pid] = { pid: it.pid, name: it.name, photo: it.photo, units: 0, revenue: 0 }); b.units += it.qty; b.revenue += v; }));
      const byStatus = Object.keys(ST.order).map((k) => ({ key: k, count: ords(R).filter((o) => o.status === k).length }));
      const custIn = [...new Set(ords(R).map((o) => o.customerId))];
      const nv = custIn.reduce((acc, cid) => { const first = Math.min(...DB.orders.filter((o) => o.customerId === cid).map((o) => o.createdAt)); acc[first >= R.a ? 'new' : 'returning']++; return acc; }, { new: 0, returning: 0 });
      return {
        range: R,
        kpis: { revenue: kp(revC, revP), orders: kp(ords(R).length, ords(P).length), avg: kp(avgC, avgP), conversion: { value: null, source: null }, processing: { value: DB.orders.filter((o) => ['new', 'confirmed', 'picking'].includes(o.status)).length }, toShip: { value: DB.orders.filter((o) => o.status === 'ready').length }, lowStock: { value: lowVariants.length }, returns: kp(rets(R), rets(P)) },
        series, byCategory: Object.entries(byCat).map(([k, v]) => ({ key: k, name: CAT[k].name, value: v })).sort((a, b) => b.value - a.value),
        top: Object.values(byProd).sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 5), byStatus, customers: nv,
        attention: { newOrders: DB.orders.filter((o) => o.status === 'new').length, failedPayments: DB.orders.filter((o) => payStatus(o) === 'failed' && o.status !== 'cancelled').length, deliveryIssues: DB.orders.filter((o) => o.delivery.status === 'issue').length, lowStock: lowVariants.length, newReturns: DB.returns.filter((x) => x.status === 'new').length, reviews: DB.reviewsPending, refundsDue: DB.orders.filter((o) => o.status === 'cancelled' && totals(o).net > 0).length }
      };
    }],
    ['GET', '/orders', (p, q) => {
      need('orders.view');
      const R = q.period ? periodRange(q) : null;
      let rows = DB.orders.map((o) => orderRow(o)).filter((r) => (!q.q || textHit(q.q, r.number, r.customer, r.phone)) && (!q.payment || r.payment === q.payment) && (!q.delivery || r.delivery === q.delivery) && (!q.manager || (q.manager === 'none' ? !r.managerId : r.managerId === q.manager)) && (!q.customer || r.customerId === q.customer) && (!R || (r.createdAt >= R.a && r.createdAt < R.b)));
      const facets = Object.fromEntries(Object.keys(ST.order).map((k) => [k, rows.filter((r) => r.status === k).length])); facets.all = rows.length;
      if (q.status) rows = rows.filter((r) => r.status === q.status);
      const [key, dir] = (q.sort || 'createdAt:desc').split(':'), m = dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => (a[key] > b[key] ? m : a[key] < b[key] ? -m : 0));
      return Object.assign(page(rows, q), { facets });
    }],
    ['POST', '/orders', (p, q, b) => {
      need('orders.create');
      let cust = b.customerId && DB.customers.find((c) => c.id === b.customerId);
      if (!cust) { if (!b.newCustomer || !b.newCustomer.name) throw new ApiError(422, 'Укажите клиента', { customer: 'Выберите клиента или введите имя' }); cust = { id: uid('c'), name: b.newCustomer.name, phone: b.newCustomer.phone || '', email: b.newCustomer.email || '', addresses: [], registeredAt: Date.now(), consent: { email: false, sms: false }, notes: [], comms: [] }; DB.customers.push(cust); }
      if (!b.items || !b.items.length) throw new ApiError(422, 'Добавьте хотя бы один товар', { items: 'Нет позиций' });
      const items = b.items.map((l) => { const [pr, v] = findV(l.variantId); if (avail(v) < l.qty) throw new ApiError(409, 'Недостаточно остатка: ' + pr.name + ' ' + v.size); return { variantId: v.id, pid: pr.id, name: pr.name, sku: v.sku, color: v.color, size: v.size, price: v.price || pr.salePrice || pr.price, discount: 0, qty: l.qty, photo: pr.media[0] ? pr.media[0].src : null }; });
      const n = Math.max(...DB.orders.map((o) => +o.number.slice(3))) + 1, now = Date.now(), dm = b.deliveryMethod || 'courier';
      const sub = sum(items, (x) => x.price * x.qty);
      const o = { id: 'o' + n, number: 'SK-' + n, createdAt: now, source: 'manual', customerId: cust.id, status: 'new', managerId: me().id, items, promo: null, comment: b.comment || '', delivery: { method: dm, carrier: dm === 'post' ? 'Почта России' : 'СДЭК', price: sub >= 10000 ? 0 : DELIVERY_METHODS[dm][1], recipient: cust.name, phone: cust.phone, address: b.address || (cust.addresses[0] ? cust.addresses[0].city + ', ' + cust.addresses[0].line : ''), tracking: '', etaFrom: now + 2 * DAY, etaTo: now + 5 * DAY, status: 'not_shipped', weight: 0.4 * items.length }, paymentMethod: b.paymentMethod || 'cod', payments: [], history: [{ at: now, actor: me().id, type: 'created', text: 'Заказ создан вручную сотрудником' }], notes: [], comms: [], adjustments: [] };
      DB.orders.push(o); reserve(o, 1); audit('order', 'Создан заказ вручную', o.number, [{ field: 'Сумма', from: '—', to: fmt(totals(o).total) }]);
      return { id: o.id, number: o.number };
    }],
    ['POST', '/orders/bulk', (p, q, b) => {
      need('orders.edit'); let ok = 0; const errors = [];
      b.ids.forEach((id) => { try { if (b.action === 'status') setStatus(findO(id), b.value, 'Массовое изменение'); if (b.action === 'assign') { const o = findO(id); o.managerId = b.value || null; o.history.push({ at: Date.now(), actor: me().id, type: 'assign', text: 'Ответственный: ' + (b.value ? STAFF_BY[b.value].name : 'не назначен') }); } ok++; } catch (e) { errors.push(findO(id).number + ': ' + e.message); } });
      return { ok, errors };
    }],
    ['GET', '/orders/:id', (p) => {
      need('orders.view');
      const o = findO(p.id), c = DB.customers.find((x) => x.id === o.customerId), cs = c ? custStats(c) : {};
      const statusIdx = FLOW.indexOf(o.status);
      return Object.assign(clone(o), { totals: totals(o), payment: payStatus(o), customer: c && Object.assign(clone(c), cs, { recent: DB.orders.filter((x) => x.customerId === c.id && x.id !== o.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 4).map(orderRow) }), manager: o.managerId ? STAFF_BY[o.managerId] : null, editable: ['new', 'confirmed'].includes(o.status), next: statusIdx < 0 || o.status === 'completed' ? [] : FLOW.slice(statusIdx + 1), canCancel: statusIdx >= 0 && statusIdx <= FLOW.indexOf('ready'), returns: DB.returns.filter((r) => r.orderId === o.id) });
    }],
    ['POST', '/orders/:id/status', (p, q, b) => { need('orders.edit'); const o = findO(p.id); setStatus(o, b.status, b.comment); return { ok: true }; }],
    ['POST', '/orders/:id/assign', (p, q, b) => { need('orders.edit'); const o = findO(p.id); const prev = o.managerId; o.managerId = b.managerId || null; o.history.push({ at: Date.now(), actor: me().id, type: 'assign', text: 'Ответственный: ' + (o.managerId ? STAFF_BY[o.managerId].name : 'не назначен') }); audit('order', 'Изменён ответственный', o.number, [{ field: 'Менеджер', from: prev ? STAFF_BY[prev].name : '—', to: o.managerId ? STAFF_BY[o.managerId].name : '—' }]); return { ok: true }; }],
    ['POST', '/orders/:id/items', (p, q, b) => {
      need('orders.edit'); const o = findO(p.id);
      if (!['new', 'confirmed'].includes(o.status)) throw new ApiError(409, 'Состав можно менять только до начала комплектации');
      if (!b.items.length) throw new ApiError(422, 'В заказе должна остаться хотя бы одна позиция. Чтобы убрать всё — отмените заказ.');
      const before = { items: clone(o.items), total: totals(o).total };
      reserve(o, -1);
      try { o.items = b.items.map((l) => { const old = o.items.find((x) => x.variantId === l.variantId); const [pr, v] = findV(l.variantId); if (avail(v) < l.qty) throw new ApiError(409, 'Недостаточно остатка: ' + pr.name + ' · ' + v.size + ' (доступно ' + avail(v) + ')'); return old ? Object.assign({}, old, { qty: l.qty, discount: old.qty ? Math.round(old.discount / old.qty * l.qty) : 0 }) : { variantId: v.id, pid: pr.id, name: pr.name, sku: v.sku, color: v.color, size: v.size, price: v.price || pr.salePrice || pr.price, discount: 0, qty: l.qty, photo: pr.media[0] ? pr.media[0].src : null }; }); }
      catch (e) { o.items = before.items; reserve(o, 1); throw e; }
      reserve(o, 1);
      const after = totals(o).total, adj = { at: Date.now(), actor: me().id, before: before.total, after, comment: b.comment || '' };
      o.adjustments.push(adj); o.history.push({ at: adj.at, actor: adj.actor, type: 'edit', text: 'Изменён состав заказа: ' + fmt(before.total) + ' → ' + fmt(after) + (b.comment ? ' · ' + b.comment : '') });
      audit('order', 'Изменён состав заказа', o.number, [{ field: 'Сумма', from: fmt(before.total), to: fmt(after) }]);
      return { ok: true };
    }],
    ['POST', '/orders/:id/notes', (p, q, b) => { need('orders.edit'); const o = findO(p.id); if (!b.text || !b.text.trim()) throw new ApiError(422, 'Пустая заметка'); o.notes.push({ at: Date.now(), actor: me().id, text: b.text.trim() }); return { ok: true }; }],
    ['POST', '/orders/:id/shipping', (p, q, b) => { need('orders.edit'); const o = findO(p.id); const ch = []; if (b.tracking != null && b.tracking !== o.delivery.tracking) { ch.push({ field: 'Трек-номер', from: o.delivery.tracking || '—', to: b.tracking || '—' }); o.delivery.tracking = b.tracking; } if (b.status && b.status !== o.delivery.status) { ch.push({ field: 'Доставка', from: ST.delivery[o.delivery.status][0], to: ST.delivery[b.status][0] }); o.delivery.status = b.status; } if (ch.length) { o.history.push({ at: Date.now(), actor: me().id, type: 'shipping', text: ch.map((c) => c.field + ': ' + c.to).join(' · ') }); audit('order', 'Обновлена доставка', o.number, ch); } return { ok: true }; }],
    ['POST', '/orders/:id/payments', (p, q, b) => {
      const o = findO(p.id), t = totals(o), amount = Math.round(+b.amount || 0);
      if (b.type === 'refund') { need('refunds'); if (amount <= 0 || amount > t.net) throw new ApiError(422, 'Сумма возврата должна быть от 1 до ' + fmt(t.net), { amount: 'Максимум ' + fmt(t.net) }); }
      else { need('orders.edit'); if (amount <= 0 || amount > t.due) throw new ApiError(422, 'Сумма оплаты должна быть от 1 до ' + fmt(t.due), { amount: 'К оплате ' + fmt(t.due) }); }
      const rec = { id: uid('pay'), type: b.type === 'refund' ? 'refund' : 'payment', amount, method: b.method || o.paymentMethod, status: 'succeeded', txn: 'demo_manual_' + Date.now().toString(16), at: Date.now(), actor: me().id, comment: b.comment || '' };
      o.payments.push(rec); o.history.push({ at: rec.at, actor: rec.actor, type: 'payment', text: (rec.type === 'refund' ? 'Возврат средств ' : 'Оплата получена ') + fmt(amount) + ' (демо-запись)' });
      audit('payment', rec.type === 'refund' ? 'Выполнен возврат средств' : 'Зарегистрирована оплата', o.number, [{ field: 'Сумма', from: '—', to: fmt(amount) }]);
      return { ok: true };
    }],
    ['GET', '/products', (p, q) => {
      need('products.view');
      let rows = DB.products.map(productRow).filter((r) => (!q.q || textHit(q.q, r.name, r.sku) || DB.products.find((x) => x.id === r.id).variants.some((v) => v.sku.toLowerCase().includes(q.q.toLowerCase()) || v.barcode.includes(q.q))) && (!q.cat || r.cat === q.cat) && (!q.stock || r.stock === q.stock));
      const facets = Object.fromEntries(Object.keys(ST.product).map((k) => [k, rows.filter((r) => r.status === k).length])); facets.all = rows.filter((r) => r.status !== 'archived').length;
      rows = q.status ? rows.filter((r) => r.status === q.status) : rows.filter((r) => r.status !== 'archived');
      const [key, dir] = (q.sort || 'updatedAt:desc').split(':'), m = dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => { const x = key === 'price' ? a.salePrice || a.price : a[key], y = key === 'price' ? b.salePrice || b.price : b[key]; return typeof x === 'string' ? x.localeCompare(y, 'ru') * m : (x - y) * m; });
      return Object.assign(page(rows, q), { facets });
    }],
    ['GET', '/products/:id', (p) => { need('products.view'); const pr = findP(p.id); return Object.assign(clone(pr), { row: productRow(pr), variants: pr.variants.map((v) => Object.assign(clone(v), { onHand: st(v).onHand, reserved: st(v).reserved, available: avail(v), state: vState(v) })) }); }],
    ['POST', '/products', (p, q, b) => { need('products.create'); return saveProduct(null, b); }],
    ['PUT', '/products/:id', (p, q, b) => { need('products.edit'); return saveProduct(findP(p.id), b); }],
    ['POST', '/products/:id/duplicate', (p) => {
      need('products.create'); const src = findP(p.id), c = clone(src), n = DB.products.length + 1001, now = Date.now();
      c.id = 'p' + n + Math.random().toString(36).slice(2, 4); c.sku = src.sku + '-COPY'; c.name = src.name + ' (копия)'; c.slug = src.slug + '-copy'; c.status = 'draft'; c.createdAt = c.updatedAt = now;
      c.variants.forEach((v) => { v.id = c.id + v.id.slice(src.id.length); v.sku = v.sku.replace(src.sku, c.sku); v.stock = { main: { onHand: 0, reserved: 0 } }; v.barcode = ''; });
      c.media.forEach((m, i) => (m.id = c.id + '-m' + i));
      DB.products.unshift(c); audit('product', 'Товар дублирован', c.name, [{ field: 'Источник', from: '—', to: src.sku }]); return { id: c.id };
    }],
    ['POST', '/products/bulk', (p, q, b) => {
      const list = b.ids.map(findP), ch = [];
      if (b.action === 'price') { need('prices'); list.forEach((pr) => { const old = pr.price; const v = b.mode === 'percent' ? pr.price * (1 + b.value / 100) : pr.price + b.value; pr.price = Math.max(1, Math.round(v / 10) * 10); if (pr.salePrice && pr.salePrice >= pr.price) pr.salePrice = null; pr.updatedAt = Date.now(); ch.push({ field: pr.name, from: fmt(old), to: fmt(pr.price) }); }); audit('product', 'Массовое изменение цен', list.length + ' товаров', ch); }
      else if (b.action === 'category') { need('products.edit'); list.forEach((pr) => { ch.push({ field: pr.name, from: CAT[pr.cat].name, to: CAT[b.value].name }); pr.cat = b.value; pr.updatedAt = Date.now(); }); audit('product', 'Массовая смена категории', list.length + ' товаров', ch); }
      else if (b.action === 'status') { need(b.value === 'archived' ? 'products.delete' : 'products.edit'); if (b.value === 'active') need('publish'); list.forEach((pr) => { ch.push({ field: pr.name, from: ST.product[pr.status][0], to: ST.product[b.value][0] }); pr.status = b.value; pr.updatedAt = Date.now(); }); audit('product', 'Массовая смена статуса', list.length + ' товаров', ch); }
      return { ok: list.length };
    }],
    ['GET', '/inventory', (p, q) => {
      need('inventory.view');
      const rows = [];
      DB.products.filter((pr) => pr.status !== 'archived' && (!q.cat || pr.cat === q.cat)).forEach((pr) => pr.variants.forEach((v) => { const s = st(v); rows.push({ id: v.id, pid: pr.id, name: pr.name, productStatus: pr.status, sku: v.sku, color: v.color, size: v.size, photo: v.photo || (pr.media[0] && pr.media[0].src) || null, onHand: s.onHand, reserved: s.reserved, available: avail(v), min: v.min, state: vState(v), active: v.active }); }));
      const summary = { onHand: sum(rows, (r) => r.onHand), reserved: sum(rows, (r) => r.reserved), available: sum(rows, (r) => Math.max(0, r.available)), low: rows.filter((r) => r.state === 'low').length, out: rows.filter((r) => r.state === 'out').length, variants: rows.length, value: sum(DB.products.filter((pr) => pr.status !== 'archived'), (pr) => sum(pr.variants, (v) => st(v).onHand) * pr.cost) };
      let list = rows.filter((r) => textHit(q.q, r.name, r.sku));
      if (q.filter === 'attention') list = list.filter((r) => r.state !== 'in' && r.productStatus === 'active');
      else if (q.filter && q.filter !== 'all') list = list.filter((r) => r.state === q.filter);
      if (q.filter === 'attention') list.sort((a, b) => a.available - b.available);
      return Object.assign(page(list, q), { summary, warehouses: WAREHOUSES });
    }],
    ['POST', '/inventory/adjust', (p, q, b) => {
      need('inventory.edit'); const [pr, v] = findV(b.variantId), s = st(v), qty = Math.round(+b.qty);
      if (!(qty >= 0) || (b.mode !== 'set' && qty === 0)) throw new ApiError(422, 'Укажите количество', { qty: 'Целое число больше 0' });
      if (!b.reason) throw new ApiError(422, 'Укажите причину', { reason: 'Обязательное поле' });
      const before = s.onHand, after = b.mode === 'add' ? before + qty : b.mode === 'remove' ? before - qty : qty;
      if (after < s.reserved) throw new ApiError(409, 'Нельзя: ' + s.reserved + ' шт. в резерве под заказы. Минимум после операции — ' + s.reserved + '.', { qty: 'Остаток не может быть меньше резерва (' + s.reserved + ')' });
      s.onHand = after; pr.updatedAt = Date.now();
      const mv = { id: uid('mv'), at: Date.now(), variantId: v.id, pid: pr.id, wh: b.wh || 'main', type: b.mode, delta: after - before, before, after, reason: b.reason, comment: b.comment || '', actor: me().id };
      DB.movements.unshift(mv); audit('inventory', 'Скорректированы остатки', pr.name + ' · ' + COLORS[v.color][2] + ' · ' + v.size, [{ field: 'Остаток', from: String(before), to: String(after) }], { reason: b.reason });
      return mv;
    }],
    ['POST', '/inventory/receive', (p, q, b) => {
      need('inventory.create'); const lines = (b.lines || []).filter((l) => +l.qty > 0); if (!lines.length) throw new ApiError(422, 'Добавьте хотя бы одну позицию с количеством');
      lines.forEach((l) => { const [pr, v] = findV(l.variantId), s = st(v), before = s.onHand; s.onHand += Math.round(+l.qty); DB.movements.unshift({ id: uid('mv'), at: Date.now(), variantId: v.id, pid: pr.id, wh: 'main', type: 'receipt', delta: +l.qty, before, after: s.onHand, reason: 'Приёмка поставки', comment: b.doc || '', actor: me().id }); });
      audit('inventory', 'Приёмка поступления', b.doc || 'без номера', [{ field: 'Позиций', from: '—', to: String(lines.length) }, { field: 'Единиц', from: '—', to: String(sum(lines, (l) => +l.qty)) }]);
      return { ok: lines.length };
    }],
    ['POST', '/inventory/threshold', (p, q, b) => { need('inventory.edit'); const [pr, v] = findV(b.variantId); const old = v.min; v.min = Math.max(0, Math.round(+b.min)); audit('inventory', 'Изменён порог остатка', pr.name + ' · ' + v.size, [{ field: 'Порог', from: String(old), to: String(v.min) }]); return { ok: true }; }],
    ['GET', '/inventory/movements', (p, q) => { need('inventory.view'); const rows = DB.movements.filter((m) => (!q.variantId || m.variantId === q.variantId) && (!q.type || m.type === q.type)).map((m) => { let pr = null, v = null; try { [pr, v] = findV(m.variantId); } catch (e) {} return Object.assign({}, m, { name: pr ? pr.name : '—', sku: v ? v.sku : '', color: v ? v.color : '', size: v ? v.size : '', actorName: m.actor === 'system' ? 'Система' : (STAFF_BY[m.actor] || {}).name || m.actor }); }).filter((r) => textHit(q.q, r.name, r.sku, r.reason, r.comment)); return page(rows, q); }],
    ['GET', '/customers', (p, q) => {
      need('customers.view');
      let rows = DB.customers.map((c) => Object.assign({ id: c.id, name: c.name, phone: c.phone, email: c.email, registeredAt: c.registeredAt, city: c.addresses[0] ? c.addresses[0].city : '' }, custStats(c))).filter((r) => textHit(q.q, r.name, r.phone, r.email));
      const facets = Object.fromEntries(Object.keys(ST.segment).map((k) => [k, rows.filter((r) => r.segment === k).length])); facets.all = rows.length;
      if (q.segment) rows = rows.filter((r) => r.segment === q.segment);
      const [key, dir] = (q.sort || 'lastOrderAt:desc').split(':'), m = dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => ((a[key] || 0) > (b[key] || 0) ? m : (a[key] || 0) < (b[key] || 0) ? -m : 0));
      return Object.assign(page(rows, q), { facets });
    }],
    ['POST', '/customers', (p, q, b) => { need('customers.create'); const f = {}; if (!b.name || b.name.trim().length < 2) f.name = 'Введите имя'; if (b.phone && b.phone.replace(/\D/g, '').length !== 11) f.phone = 'Формат: +7 XXX XXX-XX-XX'; if (b.email && !/^\S+@\S+\.\S+$/.test(b.email)) f.email = 'Неверный email'; if (!b.phone && !b.email) f.phone = 'Нужен телефон или email'; if (Object.keys(f).length) throw new ApiError(422, 'Проверьте поля', f); const c = { id: uid('c'), name: b.name.trim(), phone: b.phone || '', email: b.email || '', addresses: b.city ? [{ city: b.city, line: b.address || '' }] : [], registeredAt: Date.now(), consent: { email: !!b.consentEmail, sms: !!b.consentSms }, notes: [], comms: [] }; DB.customers.unshift(c); audit('customer', 'Создан клиент менеджером', c.name); return { id: c.id }; }],
    ['GET', '/customers/:id', (p) => { need('customers.view'); const c = DB.customers.find((x) => x.id === p.id); if (!c) throw new ApiError(404, 'Клиент не найден'); return Object.assign(clone(c), custStats(c), { orderList: DB.orders.filter((o) => o.customerId === c.id).sort((a, b) => b.createdAt - a.createdAt).map(orderRow), returns: DB.returns.filter((r) => r.customerId === c.id).map((r) => Object.assign({}, r, { orderNumber: findO(r.orderId).number })) }); }],
    ['POST', '/customers/:id/notes', (p, q, b) => { need('customers.edit'); const c = DB.customers.find((x) => x.id === p.id); c.notes.push({ at: Date.now(), actor: me().id, text: b.text }); return { ok: true }; }],
    ['GET', '/search', (p, q) => {
      const s = (q.q || '').trim(); if (!s) return { products: [], orders: [], customers: [] };
      return { products: can('products.view') ? DB.products.filter((x) => textHit(s, x.name, x.sku)).slice(0, 5).map((x) => ({ id: x.id, name: x.name, sku: x.sku, photo: x.media[0] ? x.media[0].src : null })) : [], orders: can('orders.view') ? DB.orders.map(orderRow).filter((r) => textHit(s, r.number, r.customer, r.phone)).slice(0, 5) : [], customers: can('customers.view') ? DB.customers.filter((c) => textHit(s, c.name, c.phone, c.email)).slice(0, 5).map((c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email })) : [] };
    }],
    ['GET', '/notifications', () => {
      const n = [];
      DB.orders.filter((o) => o.status === 'new').slice(-6).forEach((o) => n.push({ id: 'n-o-' + o.id, kind: 'order', icon: 'cart', title: 'Новый заказ ' + o.number, text: fmt(totals(o).total) + ' · ' + (DB.customers.find((c) => c.id === o.customerId) || {}).name, at: o.createdAt, route: '/orders/' + o.id }));
      DB.orders.filter((o) => payStatus(o) === 'failed' && o.status !== 'cancelled').forEach((o) => n.push({ id: 'n-p-' + o.id, kind: 'bad', icon: 'card', title: 'Ошибка оплаты · ' + o.number, text: 'Платёж отклонён — свяжитесь с клиентом', at: (o.payments.find((x) => x.status === 'failed') || {}).at || o.createdAt, route: '/orders/' + o.id }));
      DB.orders.filter((o) => o.delivery.status === 'issue').forEach((o) => n.push({ id: 'n-d-' + o.id, kind: 'bad', icon: 'truck', title: 'Проблема доставки · ' + o.number, text: 'Адрес не найден службой доставки', at: Date.now() - 5 * H, route: '/orders/' + o.id }));
      const low = DB.products.filter((x) => x.status === 'active').flatMap((x) => x.variants.filter((v) => v.active && avail(v) <= 0).map((v) => [x, v]));
      if (low.length) n.push({ id: 'n-s-' + low.length, kind: 'warn', icon: 'warehouse', title: 'Закончились ' + plural(low.length, ['вариант', 'варианта', 'вариантов']), text: low.slice(0, 2).map(([x, v]) => x.name + ' ' + v.size).join(', ') + (low.length > 2 ? '…' : ''), at: today0() + 8 * H, route: '/inventory?filter=attention' });
      DB.returns.filter((r) => r.status === 'new').forEach((r) => n.push({ id: 'n-r-' + r.id, kind: 'info', icon: 'undo', title: 'Заявка на ' + (r.type === 'exchange' ? 'обмен ' : 'возврат ') + r.id, text: r.reason, at: r.createdAt, route: '/returns' }));
      n.push({ id: 'n-rv', kind: 'info', icon: 'star', title: DB.reviewsPending + ' отзыва ждут модерации', text: 'Раздел «Отзывы» — этап 2', at: today0() + 7 * H, route: '/reviews' });
      n.sort((a, b) => b.at - a.at); n.forEach((x) => (x.read = DB.readNotes.includes(x.id)));
      return { items: n, unread: n.filter((x) => !x.read).length };
    }],
    ['POST', '/notifications/read', (p, q, b) => { (b.ids || []).forEach((id) => { if (!DB.readNotes.includes(id)) DB.readNotes.push(id); }); return { ok: true }; }],
    ['GET', '/audit-logs', (p, q) => { need('audit.view'); const R = q.period ? periodRange(q) : null; const rows = DB.audit.filter((a) => (!q.actor || a.actor === q.actor) && (!q.type || a.type === q.type) && (!q.sensitive || a.sensitive) && (!R || (a.at >= R.a && a.at < R.b)) && textHit(q.q, a.action, a.object)).map((a) => Object.assign({}, a, { actorName: (STAFF_BY[a.actor] || {}).name || a.actor })); return page(rows, q); }]
  ];

  function setStatus(o, to, comment) {
    const from = o.status, fi = FLOW.indexOf(from), ti = FLOW.indexOf(to);
    if (from === to) return;
    if (['completed', 'cancelled', 'returned', 'refunded'].includes(from)) throw new ApiError(409, 'Заказ закрыт — статус не меняется');
    if (to === 'cancelled') { if (fi > FLOW.indexOf('ready')) throw new ApiError(409, 'Отправленный заказ нельзя отменить — оформите возврат'); }
    else if (ti <= fi) throw new ApiError(409, 'Статус можно менять только вперёд по процессу');
    if (to === 'completed' && payStatus(o) !== 'paid' && payStatus(o) !== 'partially_refunded') throw new ApiError(409, 'Нельзя завершить: заказ оплачен не полностью');
    const open = fi <= FLOW.indexOf('ready');
    if (to === 'cancelled') { reserve(o, -1); o.delivery.status = 'cancelled'; }
    if (open && ti >= FLOW.indexOf('shipped')) o.items.forEach((it) => { const [pr, v] = findV(it.variantId), s = st(v), before = s.onHand; s.onHand -= it.qty; s.reserved = Math.max(0, s.reserved - it.qty); DB.movements.unshift({ id: uid('mv'), at: Date.now(), variantId: v.id, pid: pr.id, wh: 'main', type: 'ship', delta: -it.qty, before, after: s.onHand, reason: 'Отгрузка по заказу', comment: o.number, actor: me().id }); });
    if (to === 'ready') o.delivery.status = 'ready';
    if (to === 'shipped' && o.delivery.status !== 'partially_shipped') o.delivery.status = 'in_transit';
    if (to === 'delivered' || to === 'completed') o.delivery.status = 'delivered';
    o.status = to; if (!o.managerId) o.managerId = me().id;
    o.history.push({ at: Date.now(), actor: me().id, type: 'status', from, to, text: 'Статус: ' + ST.order[from][0] + ' → ' + ST.order[to][0] + (comment ? ' · ' + comment : '') });
    audit('order', 'Изменён статус заказа', o.number, [{ field: 'Статус', from: ST.order[from][0], to: ST.order[to][0] }]);
  }

  function saveProduct(pr, b) {
    const f = {};
    if (!b.name || b.name.trim().length < 2) f.name = 'Введите название';
    if (!(+b.price > 0)) f.price = 'Цена должна быть больше 0';
    if (b.salePrice && +b.salePrice >= +b.price) f.salePrice = 'Цена по акции должна быть ниже базовой';
    if (!b.variants || !b.variants.length) f.variants = 'Добавьте хотя бы один размер и цвет';
    if (!b.cat) f.cat = 'Выберите категорию';
    const skus = new Set(); (b.variants || []).forEach((v) => { if (skus.has(v.sku)) f.variants = 'Повторяется SKU ' + v.sku; skus.add(v.sku); });
    DB.products.forEach((x) => { if (pr && x.id === pr.id) return; if (x.slug === b.slug) f.slug = 'Такой URL уже занят'; x.variants.forEach((v) => { if (skus.has(v.sku)) f.variants = 'SKU ' + v.sku + ' уже используется в «' + x.name + '»'; }); });
    if (Object.keys(f).length) throw new ApiError(422, 'Проверьте выделенные поля', f);
    const now = Date.now(), ch = [];
    if (b.customColors) Object.assign(COLORS, b.customColors);
    if (pr && (+b.price !== pr.price || (+b.salePrice || null) !== pr.salePrice)) need('prices');
    if (b.status === 'active' && (!pr || pr.status !== 'active')) need('publish');
    if (pr) {
      if (+b.price !== pr.price) ch.push({ field: 'Цена', from: fmt(pr.price), to: fmt(+b.price) });
      if ((+b.salePrice || null) !== pr.salePrice) ch.push({ field: 'Цена по акции', from: pr.salePrice ? fmt(pr.salePrice) : '—', to: b.salePrice ? fmt(+b.salePrice) : '—' });
      if (b.status !== pr.status) ch.push({ field: 'Статус', from: ST.product[pr.status][0], to: ST.product[b.status][0] });
      if (b.name !== pr.name) ch.push({ field: 'Название', from: pr.name, to: b.name });
      const removed = pr.variants.filter((v) => !b.variants.some((x) => x.id === v.id));
      removed.forEach((v) => { if (st(v).onHand > 0 || st(v).reserved > 0) throw new ApiError(409, 'Нельзя удалить вариант ' + v.sku + ': есть остаток или резерв. Отключите его или спишите остаток.', { variants: 'Вариант ' + v.sku + ' имеет остаток' }); });
    }
    const id = pr ? pr.id : 'p' + (1001 + DB.products.length) + Math.random().toString(36).slice(2, 4);
    const variants = b.variants.map((x) => { const old = pr && pr.variants.find((v) => v.id === x.id); const v = { id: old ? old.id : x.id || uid(id + '-v'), sku: x.sku, color: x.color, size: x.size, barcode: x.barcode || '', price: x.price ? +x.price : null, active: x.active !== false, photo: x.photo || null, min: old ? old.min : 3, stock: old ? old.stock : { main: { onHand: 0, reserved: 0 } } }; if (!old && +x.initial > 0) { v.stock.main.onHand = +x.initial; DB.movements.unshift({ id: uid('mv'), at: now, variantId: v.id, pid: id, wh: 'main', type: 'initial', delta: +x.initial, before: 0, after: +x.initial, reason: 'Начальный остаток', comment: 'При создании варианта', actor: me().id }); } return v; });
    const data = { id, sku: b.sku || 'SK-' + id.toUpperCase(), name: b.name.trim(), slug: b.slug || tr(b.name), cat: b.cat, collections: b.collections || [], brand: b.brand || 'SKOS', tags: b.tags || [], short: b.short || '', description: b.description || '', price: +b.price, salePrice: b.salePrice ? +b.salePrice : null, saleFrom: b.saleFrom || null, saleTo: b.saleTo || null, cost: +b.cost || 0, status: b.status || 'draft', customColors: b.customColors || {}, featured: !!b.featured, related: b.related || [], media: b.media || [], attrs: b.attrs || {}, seo: b.seo || {}, variants, createdAt: pr ? pr.createdAt : now, updatedAt: now };
    if (pr) { Object.assign(pr, data); audit('product', ch.some((c) => c.field.startsWith('Цена')) ? 'Изменена цена товара' : 'Товар изменён', pr.name, ch); }
    else { DB.products.unshift(data); audit('product', 'Создан товар', data.name, [{ field: 'Статус', from: '—', to: ST.product[data.status][0] }, { field: 'Вариантов', from: '—', to: String(variants.length) }]); }
    return { id };
  }

  // ── Adapters ──────────────────────────────────────────────────────────────
  let compiled = routes.map(([m, pat, fn]) => ({ m, fn, keys: (pat.match(/:\w+/g) || []).map((k) => k.slice(1)), re: new RegExp('^' + pat.replace(/:\w+/g, '([^/]+)') + '$') }));
  const MockAdapter = {
    name: 'mock',
    async request(method, path, { query = {}, body } = {}) {
      await sleep(UI.slow ? 1400 : 160 + Math.random() * 180);
      if (UI.failApi && !path.startsWith('/auth') && !path.startsWith('/notifications')) throw new ApiError(503, 'Сервер недоступен (имитация ошибки в демо-режиме)');
      const r = compiled.find((x) => x.m === method && x.re.test(path)); if (!r) throw new ApiError(404, 'Нет такого метода API: ' + method + ' ' + path);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(path.match(r.re)[i + 1])]));
      const res = r.fn(params, query, clone(body));
      if (method !== 'GET') { save(); emit('data', path.split('/')[1]); }
      return clone(res);
    }
  };
  // Drop-in for the real SKOS backend: SKA.setAdapter(HttpAdapter('https://api.skos.example'))
  const HttpAdapter = (base) => ({
    name: 'http',
    async request(method, path, { query, body } = {}) {
      const qs = query && Object.keys(query).length ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)) : '';
      const csrf = (document.cookie.match(/(?:^|; )csrf_token=([^;]+)/) || [])[1];
      const res = await fetch(base + '/api/v1/admin' + path + qs, { method, credentials: 'include', headers: Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}), body: body ? JSON.stringify(body) : undefined });
      if (res.status === 401) emit('auth:expired');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, data.message || res.statusText, data.fields);
      if (method !== 'GET') emit('data', path.split('/')[1]);
      return data;
    }
  });
  let adapter = MockAdapter;
  const req = (m, path, opts) => adapter.request(m, path, opts);
  const api = {
    auth: { me: () => req('GET', '/auth/me') },
    meta: () => req('GET', '/meta'),
    dashboard: (q) => req('GET', '/dashboard', { query: q }),
    orders: { list: (q) => req('GET', '/orders', { query: q }), get: (id) => req('GET', '/orders/' + id), create: (b) => req('POST', '/orders', { body: b }), bulk: (b) => req('POST', '/orders/bulk', { body: b }), setStatus: (id, b) => req('POST', '/orders/' + id + '/status', { body: b }), assign: (id, managerId) => req('POST', '/orders/' + id + '/assign', { body: { managerId } }), setItems: (id, b) => req('POST', '/orders/' + id + '/items', { body: b }), addNote: (id, text) => req('POST', '/orders/' + id + '/notes', { body: { text } }), shipping: (id, b) => req('POST', '/orders/' + id + '/shipping', { body: b }), payment: (id, b) => req('POST', '/orders/' + id + '/payments', { body: b }) },
    products: { list: (q) => req('GET', '/products', { query: q }), get: (id) => req('GET', '/products/' + id), create: (b) => req('POST', '/products', { body: b }), update: (id, b) => req('PUT', '/products/' + id, { body: b }), duplicate: (id) => req('POST', '/products/' + id + '/duplicate'), bulk: (b) => req('POST', '/products/bulk', { body: b }) },
    inventory: { list: (q) => req('GET', '/inventory', { query: q }), adjust: (b) => req('POST', '/inventory/adjust', { body: b }), receive: (b) => req('POST', '/inventory/receive', { body: b }), threshold: (b) => req('POST', '/inventory/threshold', { body: b }), movements: (q) => req('GET', '/inventory/movements', { query: q }) },
    customers: { list: (q) => req('GET', '/customers', { query: q }), get: (id) => req('GET', '/customers/' + id), create: (b) => req('POST', '/customers', { body: b }), addNote: (id, text) => req('POST', '/customers/' + id + '/notes', { body: { text } }) },
    search: (q) => req('GET', '/search', { query: { q } }),
    notifications: { list: () => req('GET', '/notifications'), read: (ids) => req('POST', '/notifications/read', { body: { ids } }) },
    audit: { list: (q) => req('GET', '/audit-logs', { query: q }) }
  };

  // ── Formatting ────────────────────────────────────────────────────────────
  const num = (n) => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('ru-RU'));
  const fmt = (n) => (n == null || isNaN(n) ? '—' : num(n) + '\u00a0₽');
  const pad = (n) => String(n).padStart(2, '0');
  const date = (t) => { if (!t) return '—'; const d = new Date(t); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); };
  const time = (t) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const rel = (t) => { if (!t) return '—'; const T0 = today0(); if (t >= T0) return 'Сегодня, ' + time(t); if (t >= T0 - DAY) return 'Вчера, ' + time(t); const d = new Date(t); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + (d.getFullYear() !== new Date().getFullYear() ? '.' + d.getFullYear() : '') + ', ' + time(t); };
  const plural = (n, f) => { const m = n % 10, h = n % 100; return n + '\u00a0' + (m === 1 && h !== 11 ? f[0] : m >= 2 && m <= 4 && (h < 12 || h > 14) ? f[1] : f[2]); };
  const TONES = { tint: ['var(--a-primary)', 'var(--a-tint)'], ok: ['var(--a-ok)', 'var(--a-ok-bg)'], warn: ['var(--a-warn)', 'var(--a-warn-bg)'], bad: ['var(--a-bad)', 'var(--a-bad-bg)'], info: ['var(--a-info)', 'var(--a-info-bg)'], neutral: ['var(--a-neutral)', 'var(--a-neutral-bg)'] };
  const badge = (kind, key) => { const s = (ST[kind] || {})[key] || [key || '—', 'neutral']; const t = TONES[s[1]]; return { label: s[0], fg: t[0], bg: t[1], key }; };
  const tone = (name) => { const t = TONES[name] || TONES.neutral; return { fg: t[0], bg: t[1] }; };
  const maskPhone = (s) => (!s ? '—' : can('pii') ? s : s.replace(/^(\+7 \d)\d\d (\d)\d\d-\d\d-(\d\d)$/, '$1•• •••-••-$3'));
  const maskEmail = (s) => (!s ? '—' : can('pii') ? s : s.replace(/^(.)[^@]*(@.*)$/, '$1•••$2'));
  const staffName = (id) => (id === 'customer' ? 'Покупатель' : id === 'system' ? 'Система' : (STAFF_BY[id] || {}).name || '—');

  // ── Navigation (hash router) + unsaved-changes guard ────────────────────
  let guard = null;
  const parse = () => { const h = (location.hash || '').replace(/^#/, '') || '/dashboard'; const [path, qs = ''] = h.split('?'); return { path, parts: path.split('/').filter(Boolean), qs, query: Object.fromEntries(new URLSearchParams(qs)) }; };
  const buildQS = (obj) => { const e = Object.entries(obj).filter(([, v]) => v !== '' && v != null && v !== false); return e.length ? '?' + new URLSearchParams(e).toString() : ''; };
  async function go(to, opts = {}) {
    if (guard && !opts.force) { const g = guard(); if (g) { const ok = await confirmDlg({ title: 'Уйти без сохранения?', body: g, confirmLabel: 'Уйти без сохранения', cancelLabel: 'Остаться', danger: true }); if (!ok) return false; guard = null; } }
    if (opts.replace) { history.replaceState(null, '', '#' + to); emit('route'); } else location.hash = to;
    return true;
  }
  addEventListener('hashchange', () => emit('route'));
  addEventListener('beforeunload', (e) => { if (guard && guard()) { e.preventDefault(); e.returnValue = ''; } });

  // ── Global overlays: confirm dialog + toasts (rendered by the shell) ────
  let dialog = null, toasts = [];
  function confirmDlg(o) { return new Promise((resolve) => { dialog = Object.assign({ confirmLabel: 'Подтвердить', cancelLabel: 'Отмена' }, o, { resolve: (v) => { dialog = null; emit('ui'); resolve(v); } }); emit('ui'); }); }
  function toast(text, opt = {}) { const t = Object.assign({ id: uid('t'), text, kind: 'ok' }, opt); toasts = toasts.concat([t]).slice(-4); emit('ui'); setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); emit('ui'); }, opt.ms || 4200); }

  // Loader for DC screens: tracks loading / error / empty / success / denied per key, ignores stale responses.
  let reqN = 0;
  async function load(comp, key, fn) {
    const n = ++reqN; comp['__' + key] = n; const prev = comp.state && comp.state[key];
    comp.setState({ [key]: { status: 'loading', data: prev && prev.data } });
    try { const data = await fn(); if (comp.__dead || comp['__' + key] !== n) return; const empty = data && Array.isArray(data.items) && !data.items.length; comp.setState({ [key]: { status: empty ? 'empty' : 'success', data } }); return data; }
    catch (e) { if (comp.__dead || comp['__' + key] !== n) return; comp.setState({ [key]: { status: e.status === 403 ? 'denied' : 'error', error: e.message, data: prev && prev.data } }); }
  }
  function downloadCSV(name, header, rows) {
    const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = '\ufeff' + [header].concat(rows).map((r) => r.map(esc).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  // Uploaded images are downscaled to a small JPEG data-URL so the demo can keep them across reloads.
  const readImage = (file, max = 900) => new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => { const img = new Image(); img.onerror = rej; img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.82)); }; img.src = fr.result; }; fr.readAsDataURL(file); });

  // ── Navigation config (IA) ────────────────────────────────────────────────
  const it = (id, label, icon, res, extra) => Object.assign({ id, label, icon, route: '/' + id, res }, extra);
  const P2 = (api, plan) => ({ phase: 2, api, plan }), P3 = (api, plan) => ({ phase: 3, api, plan });
  const NAV = [
    { id: 'overview', label: 'Обзор', items: [it('dashboard', 'Главная', 'dashboard', 'dashboard', { built: true }), it('analytics', 'Аналитика', 'chart-line', 'analytics', P3('/analytics', ['Вкладки «Продажи», «Товары», «Клиенты», «Сайт» со сравнением периодов', 'Продажи по размерам, цветам и категориям; неходовые товары', 'Retention и LTV — когда накопится достаточно данных', 'Метрики сайта появятся после подключения системы аналитики, до этого — «Нет данных»', 'Экспорт отчётов'])) ] },
    { id: 'sales', label: 'Продажи', items: [it('orders', 'Заказы', 'cart', 'orders', { built: true, badge: 'newOrders' }), it('returns', 'Возвраты и обмены', 'undo', 'returns', P2('/returns', ['Заявка: позиции и количество, причина, состояние товара, фото клиента', 'Тип запроса — возврат или обмен с заменой размера', 'Статусы от «Новая заявка» до «Обработка завершена», отказ — с причиной', 'Частичные возвраты: возврат на склад и денежный возврат через журнал платежей заказа'])), it('customers', 'Клиенты', 'users', 'customers', { built: true })] },
    { id: 'catalog', label: 'Каталог', items: [it('products', 'Все товары', 'shirt', 'products', { built: true }), it('categories', 'Категории', 'tree', 'products', P2('/categories', ['Дерево категорий с вложенностью и перетаскиванием', 'Изображение, SEO-поля и видимость на сайте', 'Перенос товаров при удалении категории'])), it('collections', 'Коллекции', 'layers', 'products', P2('/collections', ['Ручной подбор товаров', 'Автоматические правила: категория, тег, цена, дата поступления', 'Период показа и порядок на сайте'])), it('attributes', 'Размеры и характеристики', 'ruler', 'products', P2('/variants', ['Справочники размеров: XS–3XL, 46–56, W30–36 и свои', 'Палитра цветов: название и HEX', 'Шаблоны таблиц размеров', 'Наборы характеристик: состав, посадка, сезон, уход'])), it('inventory', 'Остатки и склады', 'warehouse', 'inventory', { built: true, badge: 'lowStock' })] },
    { id: 'marketing', label: 'Маркетинг', items: [it('promocodes', 'Промокоды', 'ticket', 'marketing', P2('/promotions', ['Код и тип скидки: процент или фиксированная сумма', 'Срок действия, лимит использований, минимальная сумма заказа', 'Ограничения по товарам, категориям и клиентам', 'Совместимость с другими скидками'])), it('discounts', 'Скидки и акции', 'percent', 'marketing', P2('/promotions', ['Скидка на категорию, товары или коллекцию', 'Автоматические скидки и распродажи', 'Расписание с датами начала и окончания'])), it('banners', 'Баннеры', 'image', 'content', P3('/content', ['Отдельные изображения для Desktop и Mobile', 'Заголовок, текст, CTA и ссылка', 'Период публикации и порядок показа'])), it('reviews', 'Отзывы', 'star', 'marketing', P2('/reviews (предложение)', ['Очередь модерации и фильтры', 'Ответ от бренда', 'Жалобы и статус публикации'])), it('mailings', 'Рассылки', 'mail', 'marketing', P3('/promotions', ['Шаблоны email и SMS, аудитория из сегментов', 'Предпросмотр, история, статистика', 'Отправка возможна только через подключённый сервис — без него кнопка недоступна']))] },
    { id: 'content', label: 'Контент сайта', items: [it('home-editor', 'Главная страница', 'house', 'content', P3('/content', ['Модульные блоки: hero, подборки, коллекции, промо, истории бренда', 'Добавить, скрыть, переместить, дублировать, удалить', 'Предпросмотр Desktop / Mobile, черновик и публикация'])), it('pages', 'Страницы', 'file', 'content', P3('/content', ['О бренде, контакты, доставка, оплата, возврат', 'Таблица размеров, FAQ, юридические страницы', 'Черновики и история версий'])), it('menus', 'Меню сайта', 'list', 'content', P3('/content', ['Header и footer', 'Категории и навигационные ссылки', 'Социальные сети'])), it('seo', 'SEO', 'globe', 'content', P3('/content', ['SEO страниц и товаров, URL slug', 'Предпросмотр поисковой выдачи', 'Canonical URL'])), it('media', 'Медиафайлы', 'images', 'content', P3('/media', ['Библиотека изображений', 'Альтернативный текст', 'Где используется файл']))] },
    { id: 'finance', label: 'Финансы', items: [it('payments', 'Платежи', 'card', 'finance', P3('/payments', ['Транзакции: заказ, клиент, сумма, метод, провайдер, статус', 'Ошибки и диагностика', 'Только статусы от провайдера — без данных карт'])), it('finance', 'Финансовая аналитика', 'chart-col', 'finance', P3('/analytics', ['Оборот, оплачено и возвраты — отдельно', 'Скидки, доставка, себестоимость', 'Валовая прибыль помечается как расчётная, не отчётность'])), it('refunds', 'Возвраты денежных средств', 'refund', 'finance', P3('/payments', ['Журнал денежных возвратов', 'Связь с заявками на возврат', 'Подтверждение по правам']))] },
    { id: 'logistics', label: 'Логистика', items: [it('shipments', 'Отгрузки', 'package', 'logistics', P2('/shipments', ['Подготовка отправления: вес, габариты', 'Трек-номер, стоимость, история отслеживания', 'Печать документов и этикеток'])), it('delivery', 'Доставка', 'truck', 'logistics', P2('/shipments', ['Способы доставки и зоны', 'Стоимость и бесплатный порог', 'Сроки'])), it('carriers', 'Службы доставки', 'route', 'logistics', P2('/integrations', ['Карточки СДЭК и Почты России', 'Реальный статус подключения — сейчас «Не подключено»', 'Ключи хранятся только на сервере']))] },
    { id: 'admin', label: 'Управление', items: [it('staff', 'Сотрудники', 'user-cog', 'staff', P3('/staff', ['Список сотрудников и приглашения', 'Назначение ролей', 'Сессии и 2FA'])), it('roles', 'Роли и разрешения', 'shield', 'staff', P3('/roles', ['Матрица: просмотр, создание, изменение, удаление, экспорт, подтверждение', 'Особые права: возвраты денег, цены, публикация, персональные данные', 'Собственные роли'])), it('integrations', 'Интеграции', 'plug', 'settings', P3('/integrations', ['Платёжные провайдеры и фискализация', 'Тестовый и боевой режим, webhooks, диагностика', 'Аналитика и email/SMS'])), it('audit', 'История действий', 'history', 'audit', { built: true }), it('settings', 'Настройки', 'settings', 'settings', P3('/settings', ['Общие, магазин, уведомления, безопасность', 'Юридические реквизиты — вводит владелец, прототип их не придумывает', 'Сроки хранения данных и согласия']))] }
  ];
  const NAV_BY = {}; NAV.forEach((g) => g.items.forEach((x) => (NAV_BY[x.id] = Object.assign({ group: g.label }, x))));

  const SKA = {
    api, MockAdapter, HttpAdapter, ApiError, setAdapter: (a) => { adapter = a; emit('data', '*'); }, get adapterName() { return adapter.name; },
    get ui() { return UI; }, setUI(p) { UI = Object.assign({}, UI, p); try { localStorage.setItem(UI_KEY, JSON.stringify(UI)); } catch (e) {} emit('ui'); if ('role' in p) emit('data', '*'); },
    on, emit, can, me, ROLES, STAFF, STAFF_BY, ST, FLOW, COLORS, CATEGORIES, CAT, COLLECTIONS, SIZE_SETS, ALL_SIZES, SIZE_CHARTS, WAREHOUSES, REASONS, MOVE_TYPES, DELIVERY_METHODS, PAY_METHODS, NAV, NAV_BY,
    num, fmt, date, time, rel, plural, badge, tone, maskPhone, maskEmail, staffName, translit: tr,
    route: parse, qs: buildQS, go, setGuard: (g) => (guard = g), get dialog() { return dialog; }, get toasts() { return toasts; }, confirm: confirmDlg, toast, dismissToast: (id) => { toasts = toasts.filter((x) => x.id !== id); emit('ui'); },
    load, downloadCSV, readImage,
    addRoutes(list) { compiled = compiled.concat(list.map(([m, pat, fn]) => ({ m, fn, keys: (pat.match(/:\w+/g) || []).map((k) => k.slice(1)), re: new RegExp('^' + pat.replace(/:\w+/g, '([^/]+)') + '$') }))); },
    __: { get DB() { return DB; }, save, audit, need, ApiError, findO, findP, findV, totals, payStatus, custStats, orderRow, productRow, avail, st, vState, periodRange, uid, sum, page, textHit, me, req, clone, setStatus },
    resetDemo() { localStorage.removeItem(DB_KEY); DB = generate(); emit('reset'); save(); emit('data', '*'); toast('Демо-данные сброшены к исходным'); }
  };
  window.SKA = SKA;
})();
