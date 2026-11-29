"""Plain-text transactional templates. Marketing messages are NOT sent from here (separate consent)."""

from __future__ import annotations

TEMPLATES: dict[str, dict[str, tuple[str, str]]] = {
    "verify_email": {
        "ru": (
            "Подтвердите email — SKOS",
            "Здравствуйте!\n\nПодтвердите адрес электронной почты по ссылке:\n{link}\n\n"
            "Ссылка действует {hours} ч. Если вы не регистрировались в SKOS, проигнорируйте письмо.",
        ),
        "tk": (
            "Email-i tassyklaň — SKOS",
            "Salam!\n\nEmail salgyňyzy şu salgy arkaly tassyklaň:\n{link}\n\nSalgy {hours} sagat hereket edýär.",
        ),
    },
    "password_reset": {
        "ru": (
            "Восстановление пароля — SKOS",
            "Здравствуйте!\n\nДля смены пароля перейдите по ссылке:\n{link}\n\n"
            "Ссылка действует {minutes} мин. Если вы не запрашивали смену пароля, проигнорируйте письмо.",
        ),
        "tk": (
            "Paroly dikeltmek — SKOS",
            "Salam!\n\nParoly üýtgetmek üçin şu salgy boýunça geçiň:\n{link}\n\nSalgy {minutes} minut hereket edýär.",
        ),
    },
    "order_created": {
        "ru": (
            "Заказ {number} оформлен — SKOS",
            "Здравствуйте, {name}!\n\nВаш заказ {number} принят. Сумма: {total}.\n"
            "Статус заказа можно посмотреть по ссылке: {link}\n\nСпасибо, что выбрали SKOS.",
        ),
        "tk": (
            "{number} sargyt kabul edildi — SKOS",
            "Salam, {name}!\n\n{number} sargydyňyz kabul edildi. Jemi: {total}.\nSargyt: {link}",
        ),
    },
    "order_paid": {
        "ru": ("Оплата заказа {number} получена — SKOS", "Здравствуйте, {name}!\n\nОплата заказа {number} получена."),
        "tk": ("{number} sargyt üçin töleg alyndy — SKOS", "Salam, {name}!\n\n{number} sargydyň tölegi alyndy."),
    },
    "order_status": {
        "ru": ("Заказ {number}: {status}", "Здравствуйте, {name}!\n\nСтатус заказа {number}: {status}.\n{extra}"),
        "tk": ("{number} sargyt: {status}", "Salam, {name}!\n\n{number} sargydyň ýagdaýy: {status}.\n{extra}"),
    },
    "order_cancelled": {
        "ru": ("Заказ {number} отменён — SKOS", "Здравствуйте, {name}!\n\nЗаказ {number} отменён. {extra}"),
        "tk": ("{number} sargyt ýatyryldy — SKOS", "Salam, {name}!\n\n{number} sargyt ýatyryldy. {extra}"),
    },
    "refund_completed": {
        "ru": ("Возврат средств по заказу {number}", "Здравствуйте!\n\nВозврат {amount} по заказу {number} проведён."),
        "tk": ("{number} sargyt boýunça pul gaýtarmak", "Salam!\n\n{number} sargyt boýunça {amount} gaýtaryldy."),
    },
    "return_status": {
        "ru": ("Заявка на возврат {number}: {status}", "Здравствуйте!\n\nСтатус заявки {number}: {status}.\n{extra}"),
        "tk": ("{number} gaýtarma arzasy: {status}", "Salam!\n\n{number} arzanyň ýagdaýy: {status}.\n{extra}"),
    },
    "data_request_received": {
        "ru": (
            "Запрос по персональным данным получен — SKOS",
            "Здравствуйте!\n\nМы получили ваш запрос ({type}). Ответ будет направлен до {due}.",
        ),
        "tk": ("Şahsy maglumatlar boýunça haýyş alyndy — SKOS", "Salam!\n\nHaýyşyňyz ({type}) alyndy. Jogap: {due}."),
    },
}

ORDER_STATUS_LABELS: dict[str, dict[str, str]] = {
    "pending_payment": {"ru": "ожидает оплаты", "tk": "töleg garaşylýar"},
    "pending_confirmation": {"ru": "ожидает подтверждения", "tk": "tassyklama garaşylýar"},
    "paid": {"ru": "оплачен", "tk": "tölendi"},
    "processing": {"ru": "в обработке", "tk": "işlenýär"},
    "packed": {"ru": "собран", "tk": "taýýarlandy"},
    "shipped": {"ru": "передан в доставку", "tk": "ugradyldy"},
    "delivered": {"ru": "доставлен", "tk": "gowşuryldy"},
    "completed": {"ru": "выполнен", "tk": "tamamlandy"},
    "cancelled": {"ru": "отменён", "tk": "ýatyryldy"},
    "return_requested": {"ru": "оформлен возврат", "tk": "gaýtarma resmileşdirildi"},
    "returned": {"ru": "возвращён", "tk": "gaýtaryldy"},
}


class _SafeDict(dict):
    def __missing__(self, key: str) -> str:
        return ""


def render(template: str, locale: str, params: dict) -> tuple[str, str]:
    variants = TEMPLATES[template]
    subject, body = variants.get(locale) or variants["ru"]
    safe = _SafeDict(params)
    return subject.format_map(safe), body.format_map(safe)
