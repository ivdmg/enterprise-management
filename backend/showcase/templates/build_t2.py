"""Build the T2 «Движение денег» Google Sheet.

Usage:
  python build_t2.py \
    --credentials "/path/to/credentials.json" \
    --spreadsheet "1XsOS7iMXtmab6iktY1GdGiu0gLbLTGb1jYHi0lY0bHw"

The service account must have Editor access. The script renames the
spreadsheet and the first tab, adds «Сводка», «Справочники», «Инструкция»,
writes 24 payment rows (Jul–Dec 2026) and applies the T1 visual language.
It is idempotent: data area is cleared and rewritten, merges and
conditional-format rules are de-duplicated through apply_layout, and the
summary chart is replaced instead of stacked.
"""

from __future__ import annotations

import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from sheets_helpers import Sheets, apply_layout, cell_format, grid, repeat, rgb  # noqa: E402

SPREADSHEET_TITLE = "02. Движение денег"
DATA_TITLE = "ПЛАТЕЖИ"

TITLE = "ДВИЖЕНИЕ ДЕНЕГ"
SUBTITLE = ("Одна строка = один платёж. ID не меняйте. Даты — ДД.ММ.ГГГГ, суммы — числами. "
            "Направление, статью и статус выбирайте из списка. Сводка считается автоматически.")

HEADERS = [
    "ID", "Дата", "Направление", "Статья", "Контрагент", "Договор", "Сумма, ₽",
    "Статус", "Счёт/касса", "Способ", "Срок оплаты", "Дата факта", "Комментарий",
]

GROUPS = [
    ("Операция", 0, 6),
    ("Деньги", 6, 8),
    ("Реквизиты", 8, 11),
    ("Факт", 11, 13),
]

# Graphite / orange palette shared with T1.
GRAPHITE = "#1F1E1C"
GRAPHITE_SOFT = "#2B2A27"
ORANGE = "#E4592B"
SUBTLE = "#F3E7DC"
SUBTLE_FG = "#3A3530"
WHITE = "#FFFFFF"
BAND = "#FAF8F4"
BORDER = "#D9D2C7"
GREEN_BG = "#EFF6E9"
GREEN_FG = "#274E13"
RED_BG = "#FBE4E1"
RED_FG = "#8A1C1C"

DIRECTIONS = ["Приход", "Расход"]
STATUSES = ["План", "Факт"]
ARTICLES = ["Выручка", "Оплата поставщику", "Зарплата", "Налоги", "Аренда", "Прочее"]
ACCOUNTS = ["Расчётный счёт, Альфа-Банк", "Расчётный счёт, Сбербанк", "Касса"]
METHODS = ["Платёжное поручение", "Банковская карта", "СБП", "Наличные"]
COUNTERPARTIES = [
    "АО «Волжский терминал»",
    "ООО «Альтаир Сервис»",
    "АО «Гранит Энерго»",
    "ООО «Северная логистика»",
    "АО «Контур Прибор»",
    "ООО «Новый причал»",
]
CONTRACTS = [f"DOG-2026-{i:03d}" for i in range(1, 13)]

# (id, date, direction, article, counterparty, contract, amount, status,
#  account, method, due_date, fact_date, comment)
DATA = [
    ("PAY-2026-001", "2026-07-03", "Приход", "Выручка", "АО «Волжский терминал»",
     "DOG-2026-001", 1_215_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-07-03", "2026-07-03", "Аванс 50% по этапу 2"),
    ("PAY-2026-002", "2026-07-10", "Расход", "Зарплата", "Сотрудники",
     "—", 620_000, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-07-10", "2026-07-10", "Зарплата за июнь"),
    ("PAY-2026-003", "2026-07-15", "Расход", "Оплата поставщику", "АО «Гранит Энерго»",
     "DOG-2026-003", 1_417_500, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-07-15", "2026-07-14", "Аванс 45% за насосное оборудование"),
    ("PAY-2026-004", "2026-07-28", "Расход", "Налоги", "УФНС по региону",
     "—", 318_400, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-07-28", "2026-07-28", "НДС за II квартал"),

    ("PAY-2026-005", "2026-08-05", "Приход", "Выручка", "АО «Контур Прибор»",
     "DOG-2026-005", 392_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-08-05", "2026-08-05", "Полная оплата поверки приборов"),
    ("PAY-2026-006", "2026-08-10", "Расход", "Аренда", "ООО «Новый причал»",
     "—", 240_000, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-08-10", "2026-08-10", "Аренда склада за август"),
    ("PAY-2026-007", "2026-08-19", "Расход", "Оплата поставщику", "ООО «Альтаир Сервис»",
     "DOG-2026-008", 230_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-08-20", "2026-08-19", "Кабель, первый транш"),
    ("PAY-2026-008", "2026-08-31", "Приход", "Выручка", "ООО «Альтаир Сервис»",
     "DOG-2026-002", 360_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-08-31", "2026-08-31", "Аванс 50% по сервисной площадке"),

    ("PAY-2026-009", "2026-09-04", "Расход", "Зарплата", "Сотрудники",
     "—", 620_000, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-09-04", "2026-09-04", "Зарплата за август"),
    ("PAY-2026-010", "2026-09-15", "Приход", "Выручка", "ООО «Новый причал»",
     "DOG-2026-006", 1_180_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-09-15", "2026-09-15", "Закрывающий платёж по ремонту вентиляции"),
    ("PAY-2026-011", "2026-09-22", "Расход", "Оплата поставщику", "ООО «Северная логистика»",
     "DOG-2026-004", 384_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-09-22", "2026-09-22", "Монтаж СКУД, этап 1"),
    ("PAY-2026-012", "2026-09-30", "Расход", "Налоги", "УФНС по региону",
     "—", 264_800, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-09-30", "2026-09-30", "НДС и страховые взносы за август"),

    ("PAY-2026-013", "2026-10-06", "Приход", "Выручка", "АО «Волжский терминал»",
     "DOG-2026-001", 1_215_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-10-06", "2026-10-06", "Этап 2, акт подписан"),
    ("PAY-2026-014", "2026-10-09", "Расход", "Аренда", "ООО «Новый причал»",
     "—", 240_000, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-10-10", "2026-10-09", "Аренда склада за октябрь"),
    ("PAY-2026-015", "2026-10-20", "Приход", "Выручка", "АО «Контур Прибор»",
     "DOG-2026-011", 3_150_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-10-20", "2026-10-20", "Оплата резервного щита, 100%"),
    ("PAY-2026-016", "2026-10-27", "Расход", "Прочее", "АО «Гранит Энерго»",
     "DOG-2026-009", 585_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-10-27", "2026-10-27", "Диагностика насосной станции"),

    ("PAY-2026-017", "2026-11-05", "Расход", "Зарплата", "Сотрудники",
     "—", 650_000, "Факт", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-11-05", "2026-11-05", "Зарплата за октябрь"),
    ("PAY-2026-018", "2026-11-12", "Приход", "Выручка", "ООО «Северная логистика»",
     "DOG-2026-010", 155_000, "Факт", "Расчётный счёт, Альфа-Банк", "СБП",
     "2026-11-12", "2026-11-12", "Финальный платёж по обновлению склада"),
    ("PAY-2026-019", "2026-11-18", "Расход", "Оплата поставщику", "ООО «Северная логистика»",
     "DOG-2026-004", 512_000, "Факт", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-11-18", "2026-11-18", "Монтаж СКУД, этап 2"),
    ("PAY-2026-020", "2026-11-25", "Расход", "Налоги", "УФНС по региону",
     "—", 301_200, "План", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-11-30", "", "НДС за октябрь, срок пропущен"),

    ("PAY-2026-021", "2026-12-01", "Приход", "Выручка", "АО «Волжский терминал»",
     "DOG-2026-007", 468_000, "План", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-12-15", "", "Аванс 30% по автоматике конвейера"),
    ("PAY-2026-022", "2026-12-01", "Расход", "Оплата поставщику", "АО «Гранит Энерго»",
     "DOG-2026-003", 630_000, "План", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-12-01", "", "Платёж отклонён банком, повтор 03.12"),
    ("PAY-2026-023", "2026-12-03", "Расход", "Зарплата", "Сотрудники",
     "—", 650_000, "План", "Расчётный счёт, Сбербанк", "Платёжное поручение",
     "2026-12-05", "", "Зарплата за ноябрь"),
    ("PAY-2026-024", "2026-12-15", "Приход", "Выручка", "ООО «Новый причал»",
     "DOG-2026-012", 240_000, "План", "Расчётный счёт, Альфа-Банк", "Платёжное поручение",
     "2026-12-20", "", "Продление лицензии на ПО"),
]

COL = {name: i for i, name in enumerate(HEADERS)}
DATA_START = 5          # 1-based first data row
SHEET_ROWS = 200
SHEET_COLS = len(HEADERS)   # 13 → A..M
MONTHS = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]

# Сводка row map (1-based).
S_KPI_HDR = 5
S_KPI_FIRST = 6
S_KPI_LAST = 13
S_MONTH_HDR = 16
S_MONTH_FIRST = 17
S_MONTH_LAST = 22
S_TOTAL = 23
S_CHART_ROW = 25


def build(credentials_path: str, spreadsheet_id: str, verify: bool = True) -> None:
    api = Sheets(credentials_path)
    meta = api.get(spreadsheet_id)
    titles = {s["properties"]["title"]: s["properties"]["sheetId"] for s in meta["sheets"]}

    api.rename_spreadsheet(spreadsheet_id, SPREADSHEET_TITLE)
    # The demo is built in +04 but TODAY()-driven metrics must follow Moscow
    # business days, otherwise "overdue" flips at the UTC date boundary.
    api.batch(spreadsheet_id, [{"updateSpreadsheetProperties": {
        "properties": {"timeZone": "Europe/Moscow"}, "fields": "timeZone"}}])

    # Resolve the data sheet: «Платежи» after a re-run, «Лист1» on a fresh sheet.
    if "Платежи" in titles:
        data_id = titles["Платежи"]
        rename_first = False
    elif "Лист1" in titles:
        data_id = titles["Лист1"]
        rename_first = True
    else:
        data_id = meta["sheets"][0]["properties"]["sheetId"]
        rename_first = True

    requests_: list[dict] = [
        {"updateSheetProperties": {
            "properties": {
                "sheetId": data_id, "title": "Платежи",
                "gridProperties": {"rowCount": SHEET_ROWS, "columnCount": SHEET_COLS,
                                   "frozenRowCount": 4, "frozenColumnCount": 1},
            },
            "fields": "title,gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)",
        }},
    ]
    for title, index in (("Сводка", 1), ("Справочники", 2), ("Инструкция", 3)):
        if title in titles:
            continue
        requests_.append({"addSheet": {"properties": {
            "title": title, "index": index,
            "gridProperties": {"rowCount": 60, "columnCount": 12},
        }}})
    api.batch(spreadsheet_id, requests_)
    del rename_first

    meta = api.get(spreadsheet_id)
    ids = {s["properties"]["title"]: s["properties"]["sheetId"] for s in meta["sheets"]}
    data_id, summary_id = ids["Платежи"], ids["Сводка"]
    refs_id, help_id = ids["Справочники"], ids["Инструкция"]

    # Drop previously added charts so a re-run does not stack duplicates.
    full = api.session.get(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
        params={"fields": "sheets(properties(sheetId),charts(chartId))"},
    )
    full.raise_for_status()
    old_charts: list[dict] = []
    for sheet in full.json().get("sheets", []):
        for chart in sheet.get("charts", []):
            old_charts.append({"deleteEmbeddedObject": {"objectId": chart["chartId"]}})
    if old_charts:
        api.batch(spreadsheet_id, old_charts)

    # Clear the writable areas so stale rows do not survive a rebuild.
    clear = api.session.post(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values:batchClear",
        json={"ranges": ["Платежи!A1:N300", "Сводка!A1:H40",
                         "Справочники!A1:H40", "Инструкция!A1:H40"]},
    )
    if clear.status_code != 200:
        raise RuntimeError(f"clear failed: {clear.status_code} {clear.text[:800]}")

    # ---------------------------------------------------------------- values
    values: list[list] = [
        ["02", TITLE, *([""] * (SHEET_COLS - 2))],
        ["", SUBTITLE, *([""] * (SHEET_COLS - 2))],
        ["ID", "Операция", "", "", "", "", "Деньги", "", "Реквизиты", "", "", "Факт", ""],
        HEADERS,
    ]
    for row in DATA:
        record = [""] * SHEET_COLS
        for key, value in zip(HEADERS, row):
            record[COL[key]] = value
        values.append(record)

    summary_values: list[list] = [[""] * 8 for _ in range(S_CHART_ROW - 1)]
    summary_values[0][1] = "ДВИЖЕНИЕ ДЕНЕГ — СВОДКА"
    summary_values[1][1] = ("Все показатели пересчитываются по листу «Платежи». "
                            "Суммы — в рублях, даты — ДД.ММ.ГГГГ.")
    summary_values[3][1] = "КЛЮЧЕВЫЕ ПОКАЗАТЕЛИ ЗА ТЕКУЩИЙ МЕСЯЦ"
    summary_values[4][1:5] = ["Показатель", "Значение", "Как считается", ""]
    kpi = [
        ("Приход за месяц, ₽",
         '=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Приход";'
         'Платежи!$B$5:$B$200;">="&EOMONTH(TODAY();-1)+1;Платежи!$B$5:$B$200;"<="&EOMONTH(TODAY();0))',
         "Сумма всех приходов с датой в текущем месяце"),
        ("Расход за месяц, ₽",
         '=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Расход";'
         'Платежи!$B$5:$B$200;">="&EOMONTH(TODAY();-1)+1;Платежи!$B$5:$B$200;"<="&EOMONTH(TODAY();0))',
         "Сумма всех расходов с датой в текущем месяце"),
        ("Чистый поток, ₽", "=C6-C7", "Приход минус расход за месяц"),
        ("Просроченные планы, шт",
         '=SUMPRODUCT((Платежи!$A$5:$A$200<>"")*(Платежи!$H$5:$H$200="План")*'
         '(Платежи!$K$5:$K$200<>"")*(Платежи!$K$5:$K$200<TODAY()))',
         "Статус «План», срок оплаты уже прошёл"),
        ("Дебиторка, ₽",
         '=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Приход";Платежи!$H$5:$H$200;"План")',
         "Приходы в статусе «План» — счета выставлены, деньги не пришли"),
        ("Кредиторка, ₽",
         '=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Расход";Платежи!$H$5:$H$200;"План")',
         "Расходы в статусе «План» — счета к оплате"),
        ("Доля факта, %",
         '=IFERROR(COUNTIF(Платежи!$H$5:$H$200;"Факт")/COUNTA(Платежи!$A$5:$A$200);0)',
         "Доля проведённых платежей от всех строк"),
        ("Средний платёж, ₽", "=IFERROR(AVERAGE(Платежи!$G$5:$G$200);0)",
         "Средняя сумма одной операции"),
    ]
    for offset, (label, formula, note) in enumerate(kpi):
        r = S_KPI_FIRST + offset
        summary_values[r - 1][1:5] = [label, formula, note, ""]

    summary_values[14][1] = "ПО МЕСЯЦАМ · ИЮЛЬ — ДЕКАБРЬ 2026"
    summary_values[15][1:6] = ["Месяц", "Приход, ₽", "Расход, ₽", "Чистый поток, ₽", "Накопительно, ₽"]
    for i, month in enumerate(MONTHS):
        r = S_MONTH_FIRST + i
        summary_values[r - 1][1] = month
        summary_values[r - 1][2] = (
            f'=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Приход";'
            f'Платежи!$B$5:$B$200;">="&$B{r};Платежи!$B$5:$B$200;"<="&EOMONTH($B{r};0))')
        summary_values[r - 1][3] = (
            f'=SUMIFS(Платежи!$G$5:$G$200;Платежи!$C$5:$C$200;"Расход";'
            f'Платежи!$B$5:$B$200;">="&$B{r};Платежи!$B$5:$B$200;"<="&EOMONTH($B{r};0))')
        summary_values[r - 1][4] = f"=C{r}-D{r}"
        summary_values[r - 1][5] = f"=E{r}" if i == 0 else f"=F{r - 1}+E{r}"
    summary_values[S_TOTAL - 1][1:6] = [
        "Итого за 6 месяцев",
        f"=SUM(C{S_MONTH_FIRST}:C{S_MONTH_LAST})",
        f"=SUM(D{S_MONTH_FIRST}:D{S_MONTH_LAST})",
        f"=SUM(E{S_MONTH_FIRST}:E{S_MONTH_LAST})",
        f"=F{S_MONTH_LAST}",
    ]

    refs_values: list[list] = [[""] * 8 for _ in range(16)]
    refs_values[0][1] = "СПРАВОЧНИКИ"
    refs_values[1][1] = "Значения для выпадающих списков. Дописывайте новые варианты вниз — списки расширятся."
    refs_values[3][1:8] = ["Направление", "Статус", "Статья", "Счёт/касса", "Способ",
                           "Контрагент", "Договор"]
    columns = [DIRECTIONS, STATUSES, ARTICLES, ACCOUNTS, METHODS, COUNTERPARTIES, CONTRACTS]
    for i in range(12):
        for c, items in enumerate(columns):
            if i < len(items):
                refs_values[4 + i][1 + c] = items[i]

    help_rows: list[list] = [[""] * 8 for _ in range(27)]
    help_rows[0][1] = "КАК РАБОТАТЬ С ЛИСТОМ «ПЛАТЕЖИ»"
    help_rows[1][1] = "Короткая инструкция для того, кто ведёт платежи. Заполняйте сверху вниз, по одной операции в строке."
    help_rows[3][1] = "СТРУКТУРА ЛИСТА"
    steps = [
        ("1", "Одна строка = один платёж. Не объединяйте ячейки в области данных и не вставляйте строки внутрь таблицы."),
        ("2", "ID (PAY-2026-XXX) не меняйте: по нему платёж связывается с договором и задачей в платформе."),
        ("3", "«Дата» — дата операции. Для плана это плановая дата, для факта — день списания или зачисления."),
        ("4", "«Срок оплаты» — дата из договора или счёта. Если срок прошёл, а статус «План», строка краснеет."),
        ("5", "«Дата факта» заполняется только при статусе «Факт» — это день, когда деньги реально ушли или пришли."),
        ("6", "Суммы вводите числами, без «₽» и пробелов: формат рубля ставится автоматически."),
        ("7", "Направление, статью, статус, счёт и способ выбирайте из выпадающего списка — так сводка не развалится."),
        ("8", "«Договор» — ID из листа договоров (DOG-2026-XXX). Для зарплаты, налогов и аренды ставьте «—»."),
        ("9", "Новые платежи добавляйте ниже последней строки: формулы сводки смотрят на весь диапазон A5:M200."),
    ]
    for i, (num, text) in enumerate(steps):
        help_rows[4 + i][1:3] = [num, text]

    help_rows[15][1] = "ЦВЕТА И СТАТУСЫ"
    status_help = [
        ("Факт", "Деньги проведены, дата факта заполнена. Строка подсвечена зелёным."),
        ("План", "Платёж запланирован, дата факта пустая. Строка остаётся в обычной заливке."),
        ("Просрочен план", "Статус «План» и срок оплаты раньше сегодняшнего дня. Строка подсвечена красным."),
        ("Чередование", "Светлые полосы разделяют строки, чтобы глаз не терял операцию в длинном списке."),
    ]
    for i, (label, text) in enumerate(status_help):
        help_rows[16 + i][1:4] = [label, text, ""]

    help_rows[21][1] = "ЧАСТЫЕ ОШИБКИ"
    errors = [
        ("Сводка не меняется", "Проверьте, что дата в колонке B — настоящая дата, а не текст. Формат: ДД.ММ.ГГГГ."),
        ("Сумма попала в расход", "Проверьте колонку «Направление»: сводка суммирует строго по «Приход» и «Расход»."),
        ("Красная строка не гаснет", "После оплаты поставьте статус «Факт» и заполните «Дату факта» — подсветка снимется."),
    ]
    for i, (label, text) in enumerate(errors):
        help_rows[22 + i][1:4] = [label, text, ""]

    api.values(spreadsheet_id, [
        {"range": f"Платежи!A1:M{len(values)}", "values": values},
        {"range": f"Сводка!A1:H{S_CHART_ROW - 1}", "values": summary_values},
        {"range": "Справочники!A1:H16", "values": refs_values},
        {"range": "Инструкция!A1:H27", "values": help_rows},
    ])

    # ------------------------------------------------------------- formatting
    fmt: list[dict] = []

    # Платежи: title / subtitle / group header / column header.
    fmt += [
        {"mergeCells": {"range": grid(data_id, 0, 1, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(data_id, 1, 2, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        repeat(grid(data_id, 0, 1, 1, SHEET_COLS),
               cell_format(bg=GRAPHITE, fg=WHITE, bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 1, SHEET_COLS),
               cell_format(bg=SUBTLE, fg=SUBTLE_FG, fontSize=10, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 0, 1, 0, 1),
               cell_format(bg=GRAPHITE, fg=ORANGE, bold=True, fontSize=14,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 0, 1), cell_format(bg=SUBTLE, fg=SUBTLE_FG),
               "userEnteredFormat(backgroundColor,textFormat)"),
    ]
    for title, start, end in GROUPS:
        start = max(start, 1)   # never merge across frozen column A
        if start >= end:
            continue
        fmt.append({"mergeCells": {"range": grid(data_id, 2, 3, start, end), "mergeType": "MERGE_ALL"}})
        fmt.append(repeat(grid(data_id, 2, 3, start, end),
                          cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10,
                                      horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                          "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
    fmt += [
        repeat(grid(data_id, 2, 3, 0, 1),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(data_id, 3, 4),
               cell_format(bg=GRAPHITE_SOFT, fg=WHITE, bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 4, SHEET_ROWS),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=9, verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        {"updateBorders": {"range": grid(data_id, 3, SHEET_ROWS),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
        repeat(grid(data_id, 4, SHEET_ROWS, COL["Сумма, ₽"], COL["Сумма, ₽"] + 1),
               {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
    ]
    for name in ("Дата", "Срок оплаты", "Дата факта"):
        idx = COL[name]
        fmt.append(repeat(grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
                          {"numberFormat": {"type": "DATE", "pattern": "DD.MM.YYYY"}},
                          "userEnteredFormat.numberFormat"))

    widths = {
        "ID": 118, "Дата": 92, "Направление": 104, "Статья": 168, "Контрагент": 205,
        "Договор": 122, "Сумма, ₽": 122, "Статус": 78, "Счёт/касса": 168,
        "Способ": 158, "Срок оплаты": 104, "Дата факта": 104, "Комментарий": 250,
    }
    for name, width in widths.items():
        idx = COL[name]
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 40), (1, 32), (2, 28), (3, 46)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # Dropdowns.
    validations = [
        ("Направление", "Справочники!$B$5:$B$6"),
        ("Статус", "Справочники!$C$5:$C$6"),
        ("Статья", "Справочники!$D$5:$D$10"),
        ("Счёт/касса", "Справочники!$E$5:$E$7"),
        ("Способ", "Справочники!$F$5:$F$8"),
    ]
    for name, ref in validations:
        idx = COL[name]
        fmt.append({"setDataValidation": {
            "range": grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
            "rule": {"condition": {"type": "ONE_OF_RANGE", "values": [{"userEnteredValue": "=" + ref}]},
                     "showCustomUi": True, "strict": True},
        }})

    # Conditional formatting, lowest priority first (apply_layout re-adds at index 0).
    fmt += [
        {"addConditionalFormatRule": {"rule": {
            "ranges": [grid(data_id, 4, SHEET_ROWS, 0, SHEET_COLS)],
            "booleanRule": {"condition": {"type": "CUSTOM_FORMULA",
                                          "values": [{"userEnteredValue": "=MOD(ROW();2)=0"}]},
                            "format": {"backgroundColor": rgb(BAND)}},
        }, "index": 0}},
        {"addConditionalFormatRule": {"rule": {
            "ranges": [grid(data_id, 4, SHEET_ROWS, 0, SHEET_COLS)],
            "booleanRule": {"condition": {"type": "CUSTOM_FORMULA",
                                          "values": [{"userEnteredValue": '=$H5="Факт"'}]},
                            "format": {"backgroundColor": rgb(GREEN_BG),
                                       "textFormat": {"foregroundColor": rgb(GREEN_FG)}}},
        }, "index": 0}},
        {"addConditionalFormatRule": {"rule": {
            "ranges": [grid(data_id, 4, SHEET_ROWS, 0, SHEET_COLS)],
            "booleanRule": {"condition": {"type": "CUSTOM_FORMULA",
                                          "values": [{"userEnteredValue":
                                                     '=AND($H5="План";$K5<>"";$K5<TODAY())'}]},
                            "format": {"backgroundColor": rgb(RED_BG),
                                       "textFormat": {"foregroundColor": rgb(RED_FG), "bold": True}}},
        }, "index": 0}},
    ]

    # ------------------------------------------------------------ Сводка
    fmt += [
        {"mergeCells": {"range": grid(summary_id, 0, 1, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 1, 2, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 3, 4, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 14, 15, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 4, 5, 3, 8), "mergeType": "MERGE_ALL"}},
        *[{"mergeCells": {"range": grid(summary_id, S_KPI_FIRST - 1 + i, S_KPI_FIRST + i, 3, 8),
                          "mergeType": "MERGE_ALL"}} for i in range(8)],
        repeat(grid(summary_id, 0, 1, 1, 8),
               cell_format(bg=GRAPHITE, fg=WHITE, bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 0, 1, 0, 1), cell_format(bg=GRAPHITE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(summary_id, 1, 2, 0, 1), cell_format(bg=SUBTLE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(summary_id, 1, 2, 1, 8),
               cell_format(bg=SUBTLE, fg=SUBTLE_FG, fontSize=10, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(summary_id, 3, 4, 1, 8),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 14, 15, 1, 8),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 4, 5, 1, 8),
               cell_format(bg=GRAPHITE_SOFT, fg=WHITE, bold=True, fontSize=9,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 5, 13, 1, 2),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 5, 13, 2, 3),
               cell_format(bg=WHITE, fg=GRAPHITE, bold=True, fontSize=11,
                           horizontalAlignment="RIGHT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 5, 13, 3, 8),
               cell_format(bg=WHITE, fg="#6E675E", fontSize=9, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(summary_id, 15, 16, 1, 6),
               cell_format(bg=GRAPHITE_SOFT, fg=WHITE, bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        repeat(grid(summary_id, 16, 22, 1, 6),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 22, 23, 1, 6),
               cell_format(bg=SUBTLE, fg=GRAPHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        {"updateBorders": {"range": grid(summary_id, 4, 13, 1, 8),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
        {"updateBorders": {"range": grid(summary_id, 15, 23, 1, 6),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
    ]
    for idx, pattern in ((2, "#,##0 ₽"),):
        fmt.append(repeat(grid(summary_id, S_KPI_FIRST - 1, S_KPI_LAST, idx, idx + 1),
                          {"numberFormat": {"type": "CURRENCY", "pattern": pattern}},
                          "userEnteredFormat.numberFormat"))
    fmt.append(repeat(grid(summary_id, 8, 9, 2, 3),
                      {"numberFormat": {"type": "NUMBER", "pattern": "#,##0"}},
                      "userEnteredFormat.numberFormat"))
    fmt.append(repeat(grid(summary_id, 11, 12, 2, 3),
                      {"numberFormat": {"type": "PERCENT", "pattern": "0%"}},
                      "userEnteredFormat.numberFormat"))
    fmt.append(repeat(grid(summary_id, S_MONTH_FIRST - 1, S_MONTH_LAST, 1, 2),
                      {"numberFormat": {"type": "DATE", "pattern": "MMM YYYY"}},
                      "userEnteredFormat.numberFormat"))
    fmt.append(repeat(grid(summary_id, S_MONTH_HDR, S_TOTAL, 2, 6),
                      {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
                      "userEnteredFormat.numberFormat"))
    for idx, width in ((0, 26), (1, 210), (2, 165), (3, 158), (4, 158), (5, 158), (6, 40), (7, 40)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 40), (1, 32), (2, 10), (3, 26), (4, 26), (13, 12), (14, 26), (15, 34)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # -------------------------------------------------------- Справочники
    fmt += [
        {"mergeCells": {"range": grid(refs_id, 0, 1, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(refs_id, 1, 2, 1, 8), "mergeType": "MERGE_ALL"}},
        repeat(grid(refs_id, 0, 1, 1, 8),
               cell_format(bg=GRAPHITE, fg=WHITE, bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(refs_id, 1, 2, 1, 8),
               cell_format(bg=SUBTLE, fg=SUBTLE_FG, fontSize=10, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(refs_id, 0, 1, 0, 1), cell_format(bg=GRAPHITE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(refs_id, 1, 2, 0, 1), cell_format(bg=SUBTLE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(refs_id, 3, 4, 1, 8),
               cell_format(bg=GRAPHITE_SOFT, fg=WHITE, bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(refs_id, 4, 16, 1, 8),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        {"updateBorders": {"range": grid(refs_id, 3, 16, 1, 8),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
    ]
    for idx, width in ((0, 26), (1, 135), (2, 105), (3, 190), (4, 190), (5, 170), (6, 220), (7, 130)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": refs_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 40), (1, 32), (2, 10), (3, 30)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": refs_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # --------------------------------------------------------- Инструкция
    fmt += [
        {"mergeCells": {"range": grid(help_id, 0, 1, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(help_id, 1, 2, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(help_id, 3, 4, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(help_id, 15, 16, 1, 8), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(help_id, 21, 22, 1, 8), "mergeType": "MERGE_ALL"}},
        repeat(grid(help_id, 0, 1, 1, 8),
               cell_format(bg=GRAPHITE, fg=WHITE, bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 1, 2, 1, 8),
               cell_format(bg=SUBTLE, fg=SUBTLE_FG, fontSize=10, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(help_id, 0, 1, 0, 1), cell_format(bg=GRAPHITE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(help_id, 1, 2, 0, 1), cell_format(bg=SUBTLE),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(help_id, 3, 4, 1, 8),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 15, 16, 1, 8),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 21, 22, 1, 8),
               cell_format(bg=ORANGE, fg=WHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 4, 13, 1, 8),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(help_id, 4, 13, 1, 2),
               cell_format(bg=WHITE, fg=ORANGE, bold=True, fontSize=10,
                           horizontalAlignment="CENTER", verticalAlignment="TOP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(help_id, 16, 20, 1, 8),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(help_id, 16, 20, 1, 3),
               cell_format(bg=WHITE, fg=GRAPHITE, bold=True, fontSize=10, verticalAlignment="TOP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 22, 25, 1, 8),
               cell_format(bg=WHITE, fg=GRAPHITE, fontSize=10, verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(help_id, 22, 25, 1, 3),
               cell_format(bg=WHITE, fg=GRAPHITE, bold=True, fontSize=10, verticalAlignment="TOP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        {"updateBorders": {"range": grid(help_id, 4, 13, 1, 8),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
    ]
    for i in range(9):
        fmt.append({"mergeCells": {"range": grid(help_id, 4 + i, 5 + i, 2, 8), "mergeType": "MERGE_ALL"}})
    for i in range(4):
        fmt.append({"mergeCells": {"range": grid(help_id, 16 + i, 17 + i, 3, 8), "mergeType": "MERGE_ALL"}})
    for i in range(3):
        fmt.append({"mergeCells": {"range": grid(help_id, 22 + i, 23 + i, 3, 8), "mergeType": "MERGE_ALL"}})
    for idx, width in ((0, 26), (1, 40), (2, 46), (3, 200), (4, 150), (5, 150), (6, 150), (7, 120)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 40), (1, 32), (2, 10), (3, 28), (15, 28), (21, 28)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # Line chart: 6 месяцев, приход и расход.
    chart = {
        "addChart": {"chart": {
            "spec": {
                "title": "Приход и расход по месяцам, ₽",
                "titleTextFormat": {"foregroundColor": rgb(GRAPHITE), "bold": True, "fontSize": 12},
                "basicChart": {
                    "chartType": "LINE",
                    "legendPosition": "BOTTOM_LEGEND",
                    "headerCount": 1,
                    "interpolateNulls": True,
                    "axis": [
                        {"position": "BOTTOM_AXIS", "title": "Месяц"},
                        {"position": "LEFT_AXIS", "title": "₽"},
                    ],
                    "domains": [{"domain": {"sourceRange": {"sources": [{
                        "sheetId": summary_id,
                        "startRowIndex": S_MONTH_HDR - 1,
                        "endRowIndex": S_MONTH_LAST,
                        "startColumnIndex": 1,
                        "endColumnIndex": 2,
                    }]}}}],
                    "series": [
                        {"series": {"sourceRange": {"sources": [{
                            "sheetId": summary_id,
                            "startRowIndex": S_MONTH_HDR - 1,
                            "endRowIndex": S_MONTH_LAST,
                            "startColumnIndex": 2,
                            "endColumnIndex": 3,
                        }]}}, "targetAxis": "LEFT_AXIS"},
                        {"series": {"sourceRange": {"sources": [{
                            "sheetId": summary_id,
                            "startRowIndex": S_MONTH_HDR - 1,
                            "endRowIndex": S_MONTH_LAST,
                            "startColumnIndex": 3,
                            "endColumnIndex": 4,
                        }]}}, "targetAxis": "LEFT_AXIS"},
                    ],
                },
            },
            "position": {"overlayPosition": {
                "anchorCell": {"sheetId": summary_id, "rowIndex": S_CHART_ROW - 1, "columnIndex": 1},
                "widthPixels": 900,
                "heightPixels": 320,
            }},
        }},
    }
    fmt.append(chart)

    apply_layout(api, spreadsheet_id, fmt)

    if verify:
        verify_sheet(api, spreadsheet_id)

    print(f"T2 built: https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit")


def verify_sheet(api: Sheets, spreadsheet_id: str) -> None:
    meta = api.get(spreadsheet_id)
    print("title:", meta["properties"]["title"], "| locale:", meta["properties"]["locale"])
    print("tabs:", [s["properties"]["title"] for s in meta["sheets"]])

    response = api.session.get(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values/Платежи!A5:M200",
        params={"valueRenderOption": "FORMATTED_VALUE"},
    )
    response.raise_for_status()
    rows = [r for r in response.json().get("values", []) if r and r[0]]
    print("data rows:", len(rows))
    for row in (rows[0], rows[-1]):
        print("  ", row[:12])

    response = api.session.get(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values/Сводка!B1:F25",
        params={"valueRenderOption": "FORMATTED_VALUE"},
    )
    response.raise_for_status()
    for row in response.json().get("values", [])[:25]:
        print("  summary:", row)

    full = api.session.get(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
        params={"fields": "sheets(properties,merges,conditionalFormats,charts(chartId))"},
    )
    full.raise_for_status()
    for sheet in full.json()["sheets"]:
        props = sheet["properties"]
        print(f"  {props['title']}: id={props['sheetId']} merges={len(sheet.get('merges', []))} "
              f"cf={len(sheet.get('conditionalFormats', []))} charts={len(sheet.get('charts', []))} "
              f"frozen={props.get('gridProperties', {}).get('frozenRowCount')}/"
              f"{props.get('gridProperties', {}).get('frozenColumnCount')}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", required=True)
    parser.add_argument("--spreadsheet", required=True)
    parser.add_argument("--no-verify", action="store_true")
    args = parser.parse_args()
    build(args.credentials, args.spreadsheet, verify=not args.no_verify)


if __name__ == "__main__":
    main()
