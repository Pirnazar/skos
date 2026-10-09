import type { Locale } from "@/i18n/config";
import type { ContentPageKey } from "@/config/navigation";

/**
 * Тексты информационных и юридических страниц. Конфигурируются здесь (или позже через CMS/backend).
 *
 * status:
 *  - "approved"    — текст из утверждённых материалов бренда (макеты SKOS Modern);
 *  - "placeholder" — ЧЕРНОВИК ДЛЯ РАЗРАБОТКИ: структура раздела без фактических условий.
 *    Такие страницы показываются с плашкой «не является действующими правилами магазина».
 *
 * Требования законодательства РФ (152-ФЗ о персональных данных, дистанционная торговля,
 * 54-ФЗ о кассовых чеках, платёжные правила) требуют отдельной юридической проверки до запуска.
 */
export interface ContentSection {
  readonly heading?: string;
  readonly paragraphs: readonly string[];
}

export interface ContentPage {
  readonly status: "approved" | "placeholder";
  readonly intro?: string;
  readonly sections: readonly ContentSection[];
  /** Показывать блок реквизитов продавца (из siteConfig.seller). */
  readonly showSeller?: boolean;
}

type PagesByLocale = Readonly<Record<ContentPageKey, ContentPage>>;

const ru: PagesByLocale = {
  about: {
    status: "approved",
    intro: "Хороший стиль должен быть доступен каждому.",
    sections: [
      {
        paragraphs: [
          "SKOS — современная мужская одежда для работы, встреч, отдыха и каждого дня. Мы уверены: хороший стиль не должен быть привилегией.",
          "Поэтому мы соединяем актуальный дизайн, комфорт и практичность — и делаем это доступным для широкого круга покупателей.",
        ],
      },
      { heading: "Актуальный дизайн", paragraphs: ["Современные силуэты и спокойная палитра, которые легко сочетать."] },
      { heading: "Комфорт", paragraphs: ["Одежда, в которой удобно весь день — от встречи до вечера."] },
      { heading: "Элегантность", paragraphs: ["Сдержанность и аккуратная посадка вместо показной роскоши."] },
      { heading: "Практичность", paragraphs: ["Вещи, которые работают вместе и подходят для разных ситуаций."] },
    ],
  },
  delivery: {
    status: "placeholder",
    sections: [
      { heading: "Способы доставки", paragraphs: ["Перечень способов доставки по странам продаж подключается из настроек магазина (backend). Сейчас в оформлении заказа они показаны в демонстрационном режиме."] },
      { heading: "Сроки и стоимость", paragraphs: ["Тарифы и сроки ещё не утверждены. До утверждения стоимость доставки рассчитывается магазином после подтверждения заказа."] },
      { heading: "Что нужно добавить перед запуском", paragraphs: ["Регионы доставки, сроки, стоимость, условия бесплатной доставки, порядок передачи заказа, адреса пунктов самовывоза."] },
    ],
  },
  payment: {
    status: "placeholder",
    sections: [
      { heading: "Способы оплаты", paragraphs: ["Доступные способы оплаты задаются для каждой страны продаж. Онлайн-оплата не подключена и в оформлении заказа показана неактивной."] },
      { heading: "Что нужно добавить перед запуском", paragraphs: ["Подтверждённые способы оплаты, платёжного провайдера, порядок выдачи кассовых чеков (для РФ — требования 54-ФЗ), условия возврата денежных средств."] },
    ],
  },
  returns: {
    status: "placeholder",
    sections: [
      { heading: "Возврат и обмен", paragraphs: ["Правила возврата и обмена ещё не утверждены. Здесь будет опубликована действующая редакция: сроки, состояние товара, порядок оформления, сроки возврата денежных средств."] },
      { heading: "Для рынка РФ", paragraphs: ["Условия должны соответствовать законодательству о защите прав потребителей и правилам дистанционной продажи — требуется проверка юристом."] },
    ],
  },
  contacts: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Контакты для покупателей", paragraphs: ["Телефон, электронная почта, время работы службы поддержки и адреса магазинов ещё не предоставлены."] },
    ],
  },
  privacy: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Структура документа", paragraphs: ["Политика обработки персональных данных должна содержать: сведения об операторе, цели и правовые основания обработки, перечень обрабатываемых данных, сроки хранения, порядок передачи третьим лицам, меры защиты, права субъекта персональных данных и порядок отзыва согласия."] },
      { heading: "Что делает сайт сейчас", paragraphs: ["Сайт сохраняет в браузере (localStorage) только состав корзины и список избранного — без персональных данных. Данные формы оформления заказа не сохраняются в браузере. Аналитика и рекламные трекеры не подключены."] },
    ],
  },
  terms: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Условия продажи", paragraphs: ["Публичная оферта / пользовательское соглашение ещё не утверждены. Документ должен описывать порядок оформления и подтверждения заказа, цены, оплату, доставку, возврат и ответственность сторон."] },
    ],
  },
  personalDataConsent: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Согласие на обработку персональных данных", paragraphs: ["Текст согласия ещё не утверждён. Он должен указывать оператора, цели обработки (оформление и доставка заказа), перечень данных (имя, фамилия, телефон, адрес, эл. почта), действия с данными, срок действия и порядок отзыва согласия."] },
      { heading: "Маркетинговые коммуникации", paragraphs: ["Согласие на рассылки запрашивается отдельно и не является обязательным для оформления заказа."] },
    ],
  },
};

const tk: PagesByLocale = {
  about: {
    status: "approved",
    intro: "Gowy stil hemmeler üçin elýeterli bolmaly.",
    sections: [
      {
        paragraphs: [
          "SKOS — iş, duşuşyklar, dynç alyş we her gün üçin döwrebap erkek eşikleri. Biz ynanýarys: gowy stil artykmaçlyk bolmaly däl.",
          "Şonuň üçin biz döwrebap dizaýny, amatlylygy we amaly ulanylyşy birleşdirýäris we muny köp müşderiler üçin elýeterli edýäris.",
        ],
      },
      { heading: "Döwrebap dizaýn", paragraphs: ["Biri-biri bilen aňsat utgaşýan häzirki zaman siluetler we asuda reňkler."] },
      { heading: "Amatlylyk", paragraphs: ["Duşuşykdan agşama çenli bütin gün amatly eşikler."] },
      { heading: "Nepislik", paragraphs: ["Görkezme baýlygyň ýerine sadalyk we takyk biçüw."] },
      { heading: "Amatly ulanyş", paragraphs: ["Bile ulanylýan we dürli ýagdaýlara laýyk eşikler."] },
    ],
  },
  delivery: {
    status: "placeholder",
    sections: [
      { heading: "Eltip bermegiň usullary", paragraphs: ["Satuw ýurtlary boýunça eltip beriş usullary dükanyň sazlamalaryndan (backend) alynýar. Häzir sargyt resmileşdirilende olar görkeziş tertibinde görkezilýär."] },
      { heading: "Möhletler we bahasy", paragraphs: ["Nyrhlar we möhletler entek tassyklanmady. Tassyklanýança eltip bermegiň bahasyny dükan sargyt tassyklanandan soň hasaplaýar."] },
    ],
  },
  payment: {
    status: "placeholder",
    sections: [
      { heading: "Töleg usullary", paragraphs: ["Elýeterli töleg usullary her satuw ýurdy üçin aýratyn bellenýär. Onlaýn töleg birikdirilmedi we işjeň däl görnüşde görkezilýär."] },
    ],
  },
  returns: {
    status: "placeholder",
    sections: [
      { heading: "Yzyna gaýtarmak we çalyşmak", paragraphs: ["Yzyna gaýtarmagyň we çalyşmagyň düzgünleri entek tassyklanmady. Bu ýerde hereket edýän görnüşi çap ediler."] },
    ],
  },
  contacts: {
    status: "placeholder",
    showSeller: true,
    sections: [{ heading: "Müşderiler üçin habarlaşmak", paragraphs: ["Telefon, e-poçta, goldaw gullugynyň iş wagty we dükanlaryň salgylary entek berilmedi."] }],
  },
  privacy: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Resminamanyň gurluşy", paragraphs: ["Şahsy maglumatlary işlemegiň syýasaty operator, işlemegiň maksatlary we esaslary, maglumatlaryň sanawy, saklamak möhletleri, üçünji taraplara bermek tertibi, gorag çäreleri we ulanyjynyň hukuklary barada maglumaty öz içine almaly."] },
      { heading: "Saýt häzir näme edýär", paragraphs: ["Saýt brauzerde (localStorage) diňe sebediň düzümini we halanlaryň sanawyny saklaýar — şahsy maglumatlarsyz. Sargyt formasynyň maglumatlary brauzerde saklanmaýar. Analitika we mahabat yzarlaýjylary birikdirilmedi."] },
    ],
  },
  terms: {
    status: "placeholder",
    showSeller: true,
    sections: [{ heading: "Satuw şertleri", paragraphs: ["Köpçülikleýin teklip / ulanyjy ylalaşygy entek tassyklanmady."] }],
  },
  personalDataConsent: {
    status: "placeholder",
    showSeller: true,
    sections: [
      { heading: "Şahsy maglumatlary işlemäge razylyk", paragraphs: ["Razylygyň teksti entek tassyklanmady. Onda operator, işlemegiň maksatlary, maglumatlaryň sanawy, möhleti we razylygy yzyna almagyň tertibi görkezilmeli."] },
      { heading: "Marketing habarlary", paragraphs: ["Habarnamalara razylyk aýratyn soralýar we sargyt etmek üçin hökmany däl."] },
    ],
  },
};

export const CONTENT_PAGES: Readonly<Record<Locale, PagesByLocale>> = { ru, tk };
