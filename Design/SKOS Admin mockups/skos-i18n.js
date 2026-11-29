// SKOS UI strings — RU / TM. Every visible label, error and message lives here.
// TM texts are a working draft: proofread by a native speaker before launch.
(function () {
  const pl = (n, f) => (window.SKOS ? window.SKOS.plural(n, f) : n + ' ' + f[0]);
  const ru = {
    code: 'ru',
    nav: { new: 'Новинки', catalog: 'Каталог', collections: 'Коллекции', about: 'О бренде', search: 'Поиск', favs: 'Избранное', cart: 'Корзина', menu: 'Меню', lang: 'Язык', home: 'Главная' },
    c: {
      demo: 'Демо-данные', demoPhotos: 'Демо-фото — иллюстрации, не товары SKOS', logoPh: 'Временный placeholder — заменить оригинальным логотипом SKOS',
      inStock: 'В наличии', out: 'Нет в наличии', left: (n) => 'Осталось ' + n + ' шт.', new: 'Новинка', size: 'Размер', color: 'Цвет', all: 'Все',
      seeAll: 'Смотреть все', allCatalog: 'Весь каталог', close: 'Закрыть', back: 'Назад', remove: 'Удалить', undo: 'Вернуть', total: 'Итого', goods: 'Товары',
      toCart: 'Перейти в корзину', continue: 'Продолжить покупки', addToCart: 'Добавить в корзину', toCartShort: 'В корзину', added: 'Добавлено в корзину', addedShort: 'Добавлено',
      buyNow: 'Купить сейчас', chooseSize: 'Выберите размер', sizeChart: 'Таблица размеров', favAdd: 'В избранное', favRemove: 'Убрать из избранного',
      favAdded: 'Добавлено в избранное', favRemoved: 'Убрано из избранного', removed: 'Товар удалён из корзины', notify: 'сообщить',
      noPhoto: 'Фото скоро появится', quickAdd: 'Быстро добавить · размер', colorsN: (n) => n + ' цв.', onesize: 'Единый', notSelected: 'не выбран',
      items: (n) => pl(n, ['товар', 'товара', 'товаров']), models: (n) => pl(n, ['модель', 'модели', 'моделей']), retry: 'Повторить', toCatalog: 'Перейти в каталог',
      sizeN: (s) => 'Размер ' + s
    },
    pn: { p01: 'Поло из трикотажного хлопка', p02: 'Поло из хлопкового пике', p03: 'Рубашка из льна', p04: 'Рубашка оксфорд', p05: 'Брюки-чинос прямого кроя', p06: 'Джинсы прямого кроя', p07: 'Пиджак однобортный', p08: 'Костюм из шерсти', p09: 'Джемпер из хлопка', p10: 'Куртка-рубашка из твила', p11: 'Кардиган на пуговицах', p12: 'Рубашка из вискозы', p13: 'Футболка из плотного хлопка', p14: 'Куртка-бомбер', p15: 'Кожаный ремень', p16: 'Шарф из шерсти' },
    colors: { ecru: 'Экрю', sand: 'Песочный', green: 'Тёмно-зелёный', graphite: 'Графит', white: 'Белый', brown: 'Коричневый', grey: 'Серый меланж', black: 'Чёрный', olive: 'Оливковый', navy: 'Тёмно-синий', sky: 'Голубой', indigo: 'Индиго' },
    cats: { suits: 'Костюмы и пиджаки', shirts: 'Рубашки', tees: 'Поло и футболки', trousers: 'Брюки и джинсы', outer: 'Верхняя одежда', knit: 'Трикотаж', acc: 'Аксессуары' },
    types: { polo: 'Поло', tee: 'Футболка', shirt: 'Рубашка', trousers: 'Брюки', jeans: 'Джинсы', blazer: 'Пиджак', suit: 'Костюм', jumper: 'Джемпер', cardigan: 'Кардиган', jacket: 'Куртка', belt: 'Ремень', scarf: 'Шарф' },
    mats: { cotton: 'Хлопок', linen: 'Лён', wool: 'Шерсть', viscose: 'Вискоза', leather: 'Кожа', synth: 'Синтетика' },
    regions: { ag: 'Ашхабад', ah: 'Ахалский велаят', bn: 'Балканский велаят', dz: 'Дашогузский велаят', lb: 'Лебапский велаят', mr: 'Марыйский велаят', msk: 'Москва', spb: 'Санкт-Петербург' },
    countries: { TM: 'Туркменистан', RU: 'Россия' },
    home: {
      kicker: 'SKOS Modern — Осень 2026', h1: ['Хороший стиль', 'должен быть', 'доступен', 'каждому.'], sub: 'Одежда, которая подчёркивает твой характер и подходит для каждого дня.',
      cta1: 'Смотреть коллекцию', cta2: 'Открыть каталог', uses: ['Работа', 'Встречи', 'Отдых', 'Каждый день'],
      k1: '01 — Категории', s1: 'Найди свой стиль', k2: '02 — Новинки', s2: 'Новая коллекция', tabs: ['Все', 'Рубашки и поло', 'Брюки и костюмы', 'Верхний слой'],
      k3: '03 — Бестселлеры', s3: 'Выбор покупателей', look: 'Образ 01 · в кадре', lookCta: 'Смотреть образ',
      b1: 'Твой стиль.', b2: 'Каждый день.', bCta: 'Открыть коллекцию', k4: '04 — О бренде', s4: 'Стиль, созданный для жизни',
      p1: 'SKOS — современная мужская одежда для работы, встреч, отдыха и каждого дня. Мы уверены: хороший стиль не должен быть привилегией.',
      p2: 'Поэтому мы соединяем актуальный дизайн, комфорт и практичность — и делаем это доступным для широкого круга покупателей.',
      aboutCta: 'Подробнее о SKOS',
      pr: [['Актуальный дизайн', 'Современные силуэты и спокойная палитра, которые легко сочетать.'], ['Комфорт', 'Одежда, в которой удобно весь день — от встречи до вечера.'], ['Элегантность', 'Сдержанность и аккуратная посадка вместо показной роскоши.'], ['Практичность', 'Вещи, которые работают вместе и подходят для разных ситуаций.']]
    },
    cat: {
      title: 'Каталог', newTitle: 'Новинки', collTitle: 'Коллекция SKOS Modern', favTitle: 'Избранное', filters: 'Фильтры', hide: 'Скрыть фильтры', show: 'Показать фильтры',
      reset: 'Сбросить', resetAll: 'Сбросить все', sort: 'Сортировка', sorts: { popular: 'Популярные', new: 'Новинки', asc: 'Цена по возрастанию', desc: 'Цена по убыванию' },
      category: 'Категория', price: 'Цена', from: 'От', to: 'До', sizeG: { top: 'Одежда', suit: 'Костюмы и брюки', jeans: 'Джинсы' }, colorF: 'Цвет', type: 'Тип одежды',
      material: 'Материал', stock: 'Наличие', onlyStock: 'Только в наличии', showAllN: (n) => 'Показать все (' + n + ')', collapse: 'Свернуть',
      emptyT: 'Ничего не найдено', emptyD: 'По выбранным фильтрам товаров нет. Уберите часть фильтров или посмотрите другие категории.', undoLast: 'Отменить последний',
      shown: (a, b) => 'Показано ' + a + ' из ' + b, loadMore: 'Показать ещё', loading: 'Загружаем…', showN: (n) => 'Показать ' + pl(n, ['товар', 'товара', 'товаров']),
      favEmptyT: 'В избранном пока пусто', favEmptyD: 'Нажмите на сердце на карточке товара, чтобы сохранить его здесь.',
      errT: 'Не удалось загрузить товары', errD: 'Проверьте подключение к интернету и попробуйте ещё раз. Выбранные фильтры сохранены.',
      sEmptyT: (q) => 'По запросу «' + q + '» ничего не найдено', sEmptyD: 'Проверьте написание или посмотрите похожие категории.', view: 'Вид сетки'
    },
    pdp: {
      views: ['Общий вид', 'Крупный план', 'В образе', 'Детали ткани', 'Фактура'], article: 'Арт.', fit: 'Посадка прямая · рост модели 186 см (mock)',
      sizeErr: 'Выберите размер, чтобы продолжить', inSize: (s) => 'В наличии в размере ' + s, leftSize: (n, s) => 'Осталось ' + n + ' шт. в размере ' + s, outSize: (s) => 'Размер ' + s + ' закончился',
      delT: 'Доставка по Туркменистану.', delD: 'Способы, сроки и стоимость — из настроек магазина.', retT: 'Возврат и обмен.', retD: 'По правилам магазина — текст подключается из настроек.',
      acc: ['Описание', 'Характеристики', 'Материал и уход', 'Доставка и возврат'],
      desc: 'Базовая вещь гардероба SKOS: спокойный цвет, аккуратная посадка, легко сочетается с другими моделями коллекции. (mock-описание)',
      spec: { article: 'Артикул', cat: 'Категория', fit: 'Посадка', fitV: 'Прямая', country: 'Страна производства', countryV: 'Уточняется' },
      comp: 'Состав', care: 'Уход', careV: 'Деликатная стирка при 30 °C. Не отбеливать. Гладить при низкой температуре. (mock)',
      ship: 'Способы, сроки и стоимость доставки, а также условия возврата подключаются из настроек магазина и здесь не указываются как фактические.',
      look: 'Дополните образ', lookK: 'Образ 01', lookTotal: 'Образ целиком', addLook: 'Добавить образ в корзину', lookAdded: 'Образ добавлен', lookNote: 'Размер M / 48 — можно изменить в корзине',
      similar: 'Похожие товары', recs: 'Рекомендуем вам', zoom: 'Увеличить', prev: 'Предыдущее фото', next: 'Следующее фото',
      chart: 'Таблица размеров', chartCols: ['Размер', 'Обхват груди', 'Обхват талии', 'Длина рукава', 'Рост'], chartNote: 'Значения в сантиметрах — демонстрационные (mock). Если вы между размерами, выбирайте больший.',
      buyHint: 'Купить сейчас — оформление только этого товара, корзина сохранится', sheetT: 'Выберите размер', notifyNote: 'Нет в наличии · сообщить'
    },
    cart: {
      title: 'Корзина', emptyT: 'В корзине пока пусто', emptyD: 'Посмотрите новую коллекцию или вернитесь к товарам из избранного.', order: 'Ваш заказ', shipLater: 'При оформлении',
      checkout: 'Перейти к оформлению', note: 'Способ доставки и оплаты выбираются на следующем шаге. Стоимость доставки зависит от региона.', recs: 'Вам может понравиться', edit: 'Изменить',
      cols: ['Товар', '', 'Количество', 'Цена', 'Сумма'], max: 'Больше нет в наличии', dec: 'Уменьшить', inc: 'Увеличить'
    },
    co: {
      title: 'Оформление заказа', secure: 'Оформление заказа', back: 'Вернуться в корзину', s1: 'Контактные данные', name: 'Имя и фамилия', namePh: 'Мерген Атаев',
      phone: 'Телефон', email: 'Эл. почта', optional: '— необязательно', s2: 'Доставка', region: 'Велаят / город', choose: 'Выберите', city: 'Город / этрап', cityPh: 'Ашхабад',
      addrDemo: 'ул. Примерная, 10, кв. 5', address: 'Адрес доставки', addressPh: 'Улица, дом, квартира, ориентир', pickupNote: 'Список магазинов для самовывоза подключается из настроек.', s3: 'Оплата',
      comment: 'Комментарий к заказу', commentPh: 'Удобное время звонка, ориентир, пожелания', agree: 'Я согласен с условиями обработки персональных данных и', policy: 'политикой конфиденциальности',
      confirm: 'Подтвердить заказ', fillDemo: 'Заполнить демо-данными', errBanner: (n) => pl(n, ['поле требует', 'поля требуют', 'полей требуют']) + ' внимания. Проверьте отмеченные поля.',
      err: { name: 'Укажите имя и фамилию', phone: (m) => 'Укажите номер в формате ' + m, region: 'Выберите велаят или город', city: 'Укажите город или этрап', address: 'Укажите улицу, дом и квартиру', agree: 'Необходимо согласие на обработку данных' },
      buyNowNote: 'Купить сейчас: оформляется только выбранный товар. Корзина сохранена.', toCartAll: 'Оформить всю корзину', byTariff: 'по тарифу', free: 'бесплатно',
      shipNote: 'Итоговая стоимость доставки подтверждается магазином.', payLabel: 'Оплата', demoNote: 'Демонстрационный сценарий: заказ никуда не отправляется, оплата не проводится.',
      step: (n) => 'Шаг ' + n + ' из 3', country: 'Страна', soon: 'скоро', emptyT: 'Нет товаров для оформления', emptyD: 'Добавьте товары в корзину, чтобы оформить заказ.'
    },
    del: { courier: ['Курьерская доставка', 'По городу и велаятам — стоимость и сроки по тарифам магазина'], pickup: ['Самовывоз из магазина', 'Адреса магазинов подключаются из настроек'], service: ['Служба доставки', 'Партнёр и условия задаются в настройках'], pickup_point: ['Пункт выдачи', 'Подключается для рынка России'] },
    pay: { cash: ['Наличными при получении', 'Оплата курьеру или в магазине'], card_on_delivery: ['Картой при получении', 'Если доступно у выбранного способа доставки'], online: ['Онлайн-оплата картой', 'Появится после подключения платёжного сервиса'] },
    ok: {
      banner: 'Демонстрационный сценарий. Заказ не создан, оплата не проводилась, магазин не получил данные. После подключения backend здесь появится реальный номер заказа.',
      h: ['Спасибо!', 'Заказ оформлен.'], hDemo: '(демо)', text: (no) => 'Демо-номер — ' + no + '. В рабочей версии подтверждение придёт на указанный телефон; способ уведомления настраивается магазином.',
      details: 'Детали заказа', recipient: 'Получатель', total: 'Итого к оплате', example: 'Пример. Оформите заказ в прототипе — здесь появятся ваши данные.', exampleName: 'Мерген Атаев · +993 65 12 34 56', exampleAddr: 'Ашхабад, ул. Примерная, 10'
    },
    info: { about: 'О бренде', delivery: 'Доставка и оплата', returns: 'Возврат', contacts: 'Контакты', privacy: 'Политика конфиденциальности', sizes: 'Таблица размеров', stores: 'Магазины', ph: 'Текст этой страницы подключается из настроек магазина. Условия, которые ещё не утверждены, здесь не указываются.' },
    search: { ph: 'Что вы ищете? Например, льняная рубашка', phM: 'Поиск по SKOS', popular: 'Популярные запросы', list: ['Льняная рубашка', 'Чинос', 'Пиджак', 'Поло', 'Джемпер', 'Джинсы'], cats: 'Категории', often: 'Часто ищут', results: (n) => 'Товары · ' + n, recent: 'Недавние', noneT: (q) => 'Ничего не найдено по запросу «' + q + '»', noneD: 'Проверьте написание или выберите популярный запрос.', all: (n) => 'Все результаты · ' + n },
    f: { slogan: 'Хороший стиль должен быть доступен каждому.', catalog: 'Каталог', buyers: 'Покупателям', brand: 'SKOS', social: 'Мы в соцсетях', socialNote: 'Ссылки на аккаунты — указать', rights: '© 2026 SKOS' },
    proto: { audit: 'Аудит', product: 'Товар', title: 'Кликабельный прототип', reset: 'Сбросить демо', photos: 'Фото', photosDemo: 'Демо-фото', photosSlots: 'Слоты', open: 'Открыть прототип', boards: 'Макеты', market: 'Рынок' }
  };
  const tm = {
    code: 'tm',
    nav: { new: 'Täzelikler', catalog: 'Katalog', collections: 'Kolleksiýalar', about: 'Brend barada', search: 'Gözleg', favs: 'Halanlarym', cart: 'Sebet', menu: 'Menýu', lang: 'Dil', home: 'Baş sahypa' },
    c: {
      demo: 'Demo maglumatlar', demoPhotos: 'Demo suratlar — illýustrasiýa, SKOS harytlary däl', logoPh: 'Wagtlaýyn placeholder — SKOS-yň asyl logotipi bilen çalyşmaly',
      inStock: 'Bar', out: 'Satuwda ýok', left: (n) => n + ' sany galdy', new: 'Täze', size: 'Ölçeg', color: 'Reňk', all: 'Hemmesi',
      seeAll: 'Hemmesini görmek', allCatalog: 'Ähli katalog', close: 'Ýapmak', back: 'Yza', remove: 'Aýyrmak', undo: 'Yzyna getirmek', total: 'Jemi', goods: 'Harytlar',
      toCart: 'Sebede geçmek', continue: 'Söwdany dowam etmek', addToCart: 'Sebede goşmak', toCartShort: 'Sebede', added: 'Sebede goşuldy', addedShort: 'Goşuldy',
      buyNow: 'Häzir satyn almak', chooseSize: 'Ölçegi saýlaň', sizeChart: 'Ölçegler tablisasy', favAdd: 'Halanlaryma', favRemove: 'Halanlarymdan aýyrmak',
      favAdded: 'Halanlaryma goşuldy', favRemoved: 'Halanlarymdan aýryldy', removed: 'Haryt sebetden aýryldy', notify: 'habar ber',
      noPhoto: 'Surat ýakynda goşular', quickAdd: 'Çalt goşmak · ölçeg', colorsN: (n) => n + ' reňk', onesize: 'Ýeke ölçeg', notSelected: 'saýlanmadyk',
      items: (n) => n + ' haryt', models: (n) => n + ' model', retry: 'Gaýtadan synanyşmak', toCatalog: 'Kataloga geçmek', sizeN: (s) => 'Ölçeg ' + s
    },
    pn: { p01: 'Trikotaž pagta polo', p02: 'Pagta pike polo', p03: 'Zygyr köýnek', p04: 'Oksford köýnek', p05: 'Göni biçüwli çinos balak', p06: 'Göni biçüwli jins', p07: 'Bir hatar düwmeli pijak', p08: 'Ýüň kostýum', p09: 'Pagta jemper', p10: 'Twil köýnek-kurtka', p11: 'Düwmeli kardigan', p12: 'Wiskoza köýnek', p13: 'Galyň pagta futbolka', p14: 'Bomber kurtka', p15: 'Deri guşak', p16: 'Ýüň şarf' },
    colors: { ecru: 'Krem', sand: 'Çäge reňki', green: 'Goýy ýaşyl', graphite: 'Grafit', white: 'Ak', brown: 'Goňur', grey: 'Çal melanž', black: 'Gara', olive: 'Zeýtun reňki', navy: 'Goýy gök', sky: 'Açyk gök', indigo: 'Indigo' },
    cats: { suits: 'Kostýumlar we pijaklar', shirts: 'Köýnekler', tees: 'Polo we futbolkalar', trousers: 'Balaklar we jinsler', outer: 'Daşky eşikler', knit: 'Trikotaž', acc: 'Aksessuarlar' },
    types: { polo: 'Polo', tee: 'Futbolka', shirt: 'Köýnek', trousers: 'Balak', jeans: 'Jins', blazer: 'Pijak', suit: 'Kostýum', jumper: 'Jemper', cardigan: 'Kardigan', jacket: 'Kurtka', belt: 'Guşak', scarf: 'Şarf' },
    mats: { cotton: 'Pagta', linen: 'Zygyr', wool: 'Ýüň', viscose: 'Wiskoza', leather: 'Deri', synth: 'Sintetika' },
    regions: { ag: 'Aşgabat', ah: 'Ahal welaýaty', bn: 'Balkan welaýaty', dz: 'Daşoguz welaýaty', lb: 'Lebap welaýaty', mr: 'Mary welaýaty', msk: 'Moskwa', spb: 'Sankt-Peterburg' },
    countries: { TM: 'Türkmenistan', RU: 'Russiýa' },
    home: {
      kicker: 'SKOS Modern — Güýz 2026', h1: ['Gowy stil', 'hemmeler üçin', 'elýeterli', 'bolmaly.'], sub: 'Häsiýetiňi görkezýän we her gün üçin laýyk eşikler.',
      cta1: 'Kolleksiýany görmek', cta2: 'Katalogy açmak', uses: ['Iş', 'Duşuşyklar', 'Dynç alyş', 'Her gün'],
      k1: '01 — Kategoriýalar', s1: 'Öz stiliňi tap', k2: '02 — Täzelikler', s2: 'Täze kolleksiýa', tabs: ['Hemmesi', 'Köýnekler we polo', 'Balaklar we kostýumlar', 'Daşky gat'],
      k3: '03 — Iň köp satylanlar', s3: 'Müşderileriň saýlawy', look: 'Obraz 01 · kadrda', lookCta: 'Obrazy görmek',
      b1: 'Seniň stiliň.', b2: 'Her gün.', bCta: 'Kolleksiýany açmak', k4: '04 — Brend barada', s4: 'Durmuş üçin döredilen stil',
      p1: 'SKOS — iş, duşuşyklar, dynç alyş we her gün üçin döwrebap erkek eşikleri. Biz ynanýarys: gowy stil artykmaçlyk bolmaly däl.',
      p2: 'Şonuň üçin biz döwrebap dizaýny, amatlylygy we amaly ulanylyşy birleşdirýäris we muny köp müşderiler üçin elýeterli edýäris.',
      aboutCta: 'SKOS barada giňişleýin',
      pr: [['Döwrebap dizaýn', 'Biri-biri bilen aňsat utgaşýan häzirki zaman siluetler we asuda reňkler.'], ['Amatlylyk', 'Duşuşykdan agşama çenli bütin gün amatly eşikler.'], ['Nepislik', 'Görkezme baýlygyň ýerine sadalyk we takyk biçüw.'], ['Amatly ulanyş', 'Bile ulanylýan we dürli ýagdaýlara laýyk eşikler.']]
    },
    cat: {
      title: 'Katalog', newTitle: 'Täzelikler', collTitle: 'SKOS Modern kolleksiýasy', favTitle: 'Halanlarym', filters: 'Süzgüçler', hide: 'Süzgüçleri gizlemek', show: 'Süzgüçleri görkezmek',
      reset: 'Arassalamak', resetAll: 'Hemmesini arassalamak', sort: 'Tertip', sorts: { popular: 'Meşhurlar', new: 'Täzeler', asc: 'Bahasy artýan tertipde', desc: 'Bahasy kemelýän tertipde' },
      category: 'Kategoriýa', price: 'Baha', from: 'Başlap', to: 'Çenli', sizeG: { top: 'Eşikler', suit: 'Kostýumlar we balaklar', jeans: 'Jinsler' }, colorF: 'Reňk', type: 'Eşik görnüşi',
      material: 'Material', stock: 'Barlygy', onlyStock: 'Diňe barlary', showAllN: (n) => 'Hemmesini görkezmek (' + n + ')', collapse: 'Ýygnamak',
      emptyT: 'Hiç zat tapylmady', emptyD: 'Saýlanan süzgüçler boýunça haryt ýok. Käbir süzgüçleri aýyryň ýa-da başga kategoriýalary görüň.', undoLast: 'Soňkusyny ýatyrmak',
      shown: (a, b) => b + ' harytdan ' + a + ' görkezildi', loadMore: 'Ýene görkezmek', loading: 'Ýüklenýär…', showN: (n) => n + ' harydy görkezmek',
      favEmptyT: 'Halanlaryňyz häzirlikçe boş', favEmptyD: 'Harydy şu ýerde saklamak üçin kartoçkadaky ýürege basyň.',
      errT: 'Harytlary ýükläp bolmady', errD: 'Internet birikmesini barlaň we gaýtadan synanyşyň. Saýlanan süzgüçler saklandy.',
      sEmptyT: (q) => '«' + q + '» boýunça hiç zat tapylmady', sEmptyD: 'Ýazylyşyny barlaň ýa-da meňzeş kategoriýalary görüň.', view: 'Tor görnüşi'
    },
    pdp: {
      views: ['Umumy görnüş', 'Ýakyndan', 'Obrazda', 'Matanyň jikme-jiklikleri', 'Dokuma'], article: 'Art.', fit: 'Göni biçüw · modeliň boýy 186 sm (mock)',
      sizeErr: 'Dowam etmek üçin ölçegi saýlaň', inSize: (s) => s + ' ölçegde bar', leftSize: (n, s) => s + ' ölçegde ' + n + ' sany galdy', outSize: (s) => s + ' ölçeg gutardy',
      delT: 'Türkmenistan boýunça eltip bermek.', delD: 'Usullary, möhletleri we bahasy — dükanyň sazlamalaryndan.', retT: 'Yzyna gaýtarmak we çalyşmak.', retD: 'Dükanyň düzgünleri boýunça — tekst sazlamalardan alynýar.',
      acc: ['Beýany', 'Häsiýetnamalary', 'Material we ideg', 'Eltip bermek we yzyna gaýtarmak'],
      desc: 'SKOS eşikler toplumynyň esasy haryty: asuda reňk, takyk biçüw, kolleksiýanyň beýleki modelleri bilen aňsat utgaşýar. (mock-beýan)',
      spec: { article: 'Artikul', cat: 'Kategoriýa', fit: 'Biçüw', fitV: 'Göni', country: 'Öndürilen ýurdy', countryV: 'Anyklanýar' },
      comp: 'Düzümi', care: 'Ideg', careV: '30 °C-de ýuwmak. Agartmaly däl. Pes temperaturada ütüklemeli. (mock)',
      ship: 'Eltip bermegiň usullary, möhletleri, bahasy we yzyna gaýtarmagyň şertleri dükanyň sazlamalaryndan alynýar we bu ýerde hakyky hökmünde görkezilmeýär.',
      look: 'Obrazy dolduryň', lookK: 'Obraz 01', lookTotal: 'Doly obraz', addLook: 'Obrazy sebede goşmak', lookAdded: 'Obraz goşuldy', lookNote: 'M / 48 ölçeg — sebetde üýtgedip bolýar',
      similar: 'Meňzeş harytlar', recs: 'Size maslahat berýäris', zoom: 'Ulaltmak', prev: 'Öňki surat', next: 'Indiki surat',
      chart: 'Ölçegler tablisasy', chartCols: ['Ölçeg', 'Döş aýlawy', 'Bil aýlawy', 'Ýeň uzynlygy', 'Boý'], chartNote: 'Bahalar santimetrde — görkeziş üçin (mock). Iki ölçegiň arasynda bolsaňyz, ulusyny saýlaň.',
      buyHint: 'Häzir satyn almak — diňe şu haryt resmileşdirilýär, sebet saklanýar', sheetT: 'Ölçegi saýlaň', notifyNote: 'Satuwda ýok · habar ber'
    },
    cart: {
      title: 'Sebet', emptyT: 'Sebet häzirlikçe boş', emptyD: 'Täze kolleksiýa serediň ýa-da halanlaryňyza gaýdyp geliň.', order: 'Siziň sargydyňyz', shipLater: 'Resmileşdirilende',
      checkout: 'Resmileşdirmäge geçmek', note: 'Eltip bermek we töleg usuly indiki ädimde saýlanýar. Eltip bermegiň bahasy sebite bagly.', recs: 'Size ýarap biler', edit: 'Üýtgetmek',
      cols: ['Haryt', '', 'Mukdary', 'Bahasy', 'Jemi'], max: 'Mundan köp ýok', dec: 'Azaltmak', inc: 'Köpeltmek'
    },
    co: {
      title: 'Sargydy resmileşdirmek', secure: 'Sargydy resmileşdirmek', back: 'Sebede gaýtmak', s1: 'Habarlaşmak üçin maglumatlar', name: 'Adyňyz we familiýaňyz', namePh: 'Mergen Ataýew',
      phone: 'Telefon', email: 'E-poçta', optional: '— hökmany däl', s2: 'Eltip bermek', region: 'Welaýat / şäher', choose: 'Saýlaň', city: 'Şäher / etrap', cityPh: 'Aşgabat',
      addrDemo: 'Nusga köçesi, 10, 5-nji öý', address: 'Eltip bermek salgysy', addressPh: 'Köçe, jaý, öý, ugur', pickupNote: 'Alyp gitmek üçin dükanlaryň sanawy sazlamalardan alynýar.', s3: 'Töleg',
      comment: 'Sargyt üçin bellik', commentPh: 'Jaň etmek üçin amatly wagt, ugur, islegler', agree: 'Şahsy maglumatlary işlemegiň şertleri we', policy: 'gizlinlik syýasaty bilen ylalaşýaryn',
      confirm: 'Sargydy tassyklamak', fillDemo: 'Demo maglumatlar bilen doldurmak', errBanner: (n) => n + ' meýdan üns talap edýär. Bellenen meýdanlary barlaň.',
      err: { name: 'Adyňyzy we familiýaňyzy ýazyň', phone: (m) => 'Belgini ' + m + ' görnüşinde ýazyň', region: 'Welaýaty ýa-da şäheri saýlaň', city: 'Şäheri ýa-da etraby ýazyň', address: 'Köçäni, jaýy we öýi ýazyň', agree: 'Maglumatlary işlemäge razylyk gerek' },
      buyNowNote: 'Häzir satyn almak: diňe saýlanan haryt resmileşdirilýär. Sebet saklandy.', toCartAll: 'Ähli sebedi resmileşdirmek', byTariff: 'nyrh boýunça', free: 'mugt',
      shipNote: 'Eltip bermegiň jemi bahasyny dükan tassyklaýar.', payLabel: 'Töleg', demoNote: 'Görkeziş ssenariýasy: sargyt hiç ýere iberilmeýär, töleg geçirilmeýär.',
      step: (n) => '3 ädimden ' + n, country: 'Ýurt', soon: 'ýakynda', emptyT: 'Resmileşdirmek üçin haryt ýok', emptyD: 'Sargyt etmek üçin sebede haryt goşuň.'
    },
    del: { courier: ['Kurýer arkaly eltip bermek', 'Şäher we welaýatlar boýunça — bahasy we möhleti dükanyň nyrhlary boýunça'], pickup: ['Dükandan alyp gitmek', 'Dükanlaryň salgylary sazlamalardan alynýar'], service: ['Eltip beriş gullugy', 'Hyzmatdaş we şertler sazlamalarda bellenýär'], pickup_point: ['Bermek nokady', 'Russiýa bazary üçin birikdirilýär'] },
    pay: { cash: ['Alanyňyzda nagt', 'Kurýere ýa-da dükanda tölemek'], card_on_delivery: ['Alanyňyzda kart bilen', 'Saýlanan eltip beriş usulynda elýeterli bolsa'], online: ['Kart bilen onlaýn töleg', 'Töleg hyzmaty birikdirilenden soň peýda bolar'] },
    ok: {
      banner: 'Görkeziş ssenariýasy. Sargyt döredilmedi, töleg geçirilmedi, dükan maglumat almady. Backend birikdirilenden soň bu ýerde hakyky sargyt belgisi peýda bolar.',
      h: ['Sag boluň!', 'Sargyt kabul edildi.'], hDemo: '(demo)', text: (no) => 'Demo belgi — ' + no + '. Iş görnüşinde tassyklama görkezilen telefona geler; habar beriş usuly dükan tarapyndan sazlanýar.',
      details: 'Sargydyň jikme-jiklikleri', recipient: 'Alyjy', total: 'Tölemeli jemi', example: 'Mysal. Prototipde sargyt ediň — bu ýerde siziň maglumatlaryňyz peýda bolar.', exampleName: 'Mergen Ataýew · +993 65 12 34 56', exampleAddr: 'Aşgabat, Nusga köçesi, 10'
    },
    info: { about: 'Brend barada', delivery: 'Eltip bermek we töleg', returns: 'Yzyna gaýtarmak', contacts: 'Habarlaşmak', privacy: 'Gizlinlik syýasaty', sizes: 'Ölçegler tablisasy', stores: 'Dükanlar', ph: 'Bu sahypanyň teksti dükanyň sazlamalaryndan alynýar. Entek tassyklanmadyk şertler bu ýerde görkezilmeýär.' },
    search: { ph: 'Näme gözleýärsiňiz? Mysal üçin, zygyr köýnek', phM: 'SKOS boýunça gözleg', popular: 'Meşhur gözlegler', list: ['Zygyr köýnek', 'Çinos', 'Pijak', 'Polo', 'Jemper', 'Jins'], cats: 'Kategoriýalar', often: 'Köp gözlenýär', results: (n) => 'Harytlar · ' + n, recent: 'Soňky gözlegler', noneT: (q) => '«' + q + '» boýunça hiç zat tapylmady', noneD: 'Ýazylyşyny barlaň ýa-da meşhur gözlegi saýlaň.', all: (n) => 'Ähli netijeler · ' + n },
    f: { slogan: 'Gowy stil hemmeler üçin elýeterli bolmaly.', catalog: 'Katalog', buyers: 'Müşderilere', brand: 'SKOS', social: 'Sosial ulgamlar', socialNote: 'Hasaplaryň salgylary — görkezmeli', rights: '© 2026 SKOS' },
    proto: { audit: 'Audit', product: 'Haryt', title: 'Basylýan prototip', reset: 'Demony täzeden başlamak', photos: 'Suratlar', photosDemo: 'Demo suratlar', photosSlots: 'Slotlar', open: 'Prototipi açmak', boards: 'Maketler', market: 'Bazar' }
  };
  window.SKOS_I18N = { ru, tm };
})();
