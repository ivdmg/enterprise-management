"""Build the T1 «Договоры и обязательства» Google Sheet.

Usage:
  python build_t1.py \
    --credentials "/path/to/credentials.json" \
    --spreadsheet "1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho"

The service account must have Editor access to the spreadsheet. The script
renames the first sheet, adds summary/reference/instruction tabs, writes the
sample data and applies formatting. It is idempotent enough for a fresh sheet;
re-running clears the data area and rewrites it.
"""

from __future__ import annotations

import argparse
import json
from datetime import date, timedelta

import requests
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials

SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]

TITLE = "ДОГОВОРЫ И ОБЯЗАТЕЛЬСТВА"
SUBTITLE = ("Одна строка = один договор. ID не меняйте. Даты — ДД.ММ.ГГГГ. "
            "Статусы и этапы выбирайте из списка. Формулы в колонках K и R не перезаписывайте.")

GROUPS = [
    ("Стороны и предмет", 0, 6),
    ("Суммы и сроки", 6, 11),
    ("Исполнение", 11, 16),
    ("Ответственность", 16, 20),
]

HEADERS = [
    "ID", "№ договора", "Контрагент", "Роль", "Предмет", "Тип",
    "Сумма, ₽", "Начало", "Срок исполнения", "Дата факта", "Просрочка, дн.",
    "Этап", "Статус", "Ответственный", "Документ", "Комментарий",
    "Пеня, %/день", "Штраф, ₽", "Риск", "Следующее действие",
]

ROLES = ["Заказчик", "Поставщик", "Подрядчик", "Партнёр"]
TYPES = ["Договор", "Счёт", "Гарантия", "Лицензия", "Доп. соглашение"]
STAGES = ["Подготовка", "Заявка", "Согласование", "Исполнение", "Приёмка", "Закрыт"]
STATUSES = ["В работе", "Просрочен", "Закрыт", "Расторгнут"]
RISKS = ["Низкий", "Средний", "Высокий"]

# (id, number, counterparty, role, subject, type, amount, start, deadline,
#  fact_date, stage, status, owner, document, comment, penalty_percent, risk, next_action)
DATA = [
    ("DOG-2026-001", "44-А/26", "АО «Волжский терминал»", "Заказчик",
     "Модернизация зоны приёмки", "Договор", 2_430_000, "2026-06-01", "2026-11-20",
     None, "Исполнение", "Просрочен", "Алина Ветрова", "", "Согласовать новый срок",
     0.1, "Высокий", "Согласовать новый график"),
    ("DOG-2026-002", "45-Б/26", "ООО «Альтаир Сервис»", "Заказчик",
     "Подготовка сервисной площадки", "Договор", 720_000, "2026-07-15", "2026-12-05",
     None, "Согласование", "В работе", "Мирон Соснов", "", "",
     0.1, "Средний", "Получить подтверждение"),
    ("DOG-2026-003", "46-В/26", "АО «Гранит Энерго»", "Поставщик",
     "Поставка насосного оборудования", "Договор", 3_150_000, "2026-05-20", "2026-10-15",
     "2026-10-10", "Приёмка", "Закрыт", "Кира Ясенева", "", "Акт подписан",
     0.05, "Низкий", "Архивировать"),
    ("DOG-2026-004", "47-Г/26", "ООО «Северная логистика»", "Подрядчик",
     "Монтаж системы контроля доступа", "Договор", 1_280_000, "2026-08-01", "2026-12-12",
     None, "Исполнение", "В работе", "Роман Камышев", "", "",
     0.1, "Средний", "Проверить готовность"),
    ("DOG-2026-005", "48-Д/26", "АО «Контур Прибор»", "Заказчик",
     "Поверка приборов узла учёта", "Счёт", 392_000, "2026-09-01", "2026-11-30",
     None, "Исполнение", "Просрочен", "Дина Рябинова", "", "Нет акта",
     0.2, "Высокий", "Запросить акт"),
    ("DOG-2026-006", "49-Е/26", "ООО «Новый причал»", "Заказчик",
     "Ремонт вентиляции производственного корпуса", "Договор", 1_180_000, "2026-04-10", "2026-09-30",
     "2026-09-28", "Закрыт", "Закрыт", "Лев Вишневский", "", "",
     0.1, "Низкий", "Архивировать"),
    ("DOG-2026-007", "50-Ж/26", "АО «Волжский терминал»", "Заказчик",
     "Замена автоматики конвейера", "Договор", 1_560_000, "2026-10-01", "2026-12-20",
     None, "Исполнение", "В работе", "Зоя Ольхина", "", "",
     0.1, "Низкий", "Сверить план работ"),
    ("DOG-2026-008", "51-З/26", "ООО «Альтаир Сервис»", "Поставщик",
     "Поставка кабельной продукции", "Счёт", 460_000, "2026-10-15", "2026-12-03",
     None, "Исполнение", "В работе", "Никита Лиственный", "", "",
     0.05, "Средний", "Подтвердить отгрузку"),
    ("DOG-2026-009", "52-И/26", "АО «Гранит Энерго»", "Подрядчик",
     "Диагностика насосной станции", "Договор", 585_000, "2026-08-20", "2026-11-10",
     "2026-11-08", "Приёмка", "Закрыт", "Мария Туманова", "", "",
     0.1, "Низкий", "Архивировать"),
    ("DOG-2026-010", "53-К/26", "ООО «Северная логистика»", "Заказчик",
     "Обновление склада", "Договор", 310_000, "2026-03-01", "2026-08-31",
     "2026-08-30", "Закрыт", "Закрыт", "Илья Берестов", "", "",
     0.1, "Низкий", "Архивировать"),
    ("DOG-2026-011", "54-Л/26", "АО «Контур Прибор»", "Заказчик",
     "Поставка и пусконаладка резервного щита", "Договор", 3_150_000, "2026-09-15", "2027-01-15",
     None, "Подготовка", "В работе", "Алина Ветрова", "", "",
     0.1, "Низкий", "Согласовать спецификацию"),
    ("DOG-2026-012", "55-М/26", "ООО «Новый причал»", "Партнёр",
     "Продление лицензии на ПО", "Лицензия", 240_000, "2026-11-01", "2026-11-25",
     None, "Согласование", "Просрочен", "Мирон Соснов", "", "Ждём счёт",
     0.2, "Высокий", "Получить счёт"),
]

COL = {name: i for i, name in enumerate(HEADERS)}
DATA_START = 5  # 1-based row of the first data record
SHEET_ROWS = 200
SHEET_COLS = len(HEADERS)


class Sheets:
    def __init__(self, credentials_path: str):
        creds = Credentials.from_service_account_file(credentials_path, scopes=SCOPES)
        creds.refresh(Request())
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Bearer {creds.token}"

    def get(self, spreadsheet_id: str) -> dict:
        response = self.session.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
            params={"fields": "spreadsheetId,properties(title,locale),sheets(properties(sheetId,title))"},
        )
        response.raise_for_status()
        return response.json()

    def layout(self, spreadsheet_id: str) -> list[dict]:
        response = self.session.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}",
            params={"fields": "sheets(properties(sheetId,title),merges,conditionalFormats)"},
        )
        response.raise_for_status()
        return response.json().get("sheets", [])

    def batch(self, spreadsheet_id: str, requests_: list[dict]) -> dict:
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}:batchUpdate",
            json={"requests": requests_},
        )
        if response.status_code != 200:
            raise RuntimeError(f"batchUpdate failed: {response.status_code} {response.text[:2000]}")
        return response.json()

    def values(self, spreadsheet_id: str, data: list[dict], value_input_option: str = "USER_ENTERED") -> dict:
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values:batchUpdate",
            json={"valueInputOption": value_input_option, "data": data},
        )
        if response.status_code != 200:
            raise RuntimeError(f"values failed: {response.status_code} {response.text[:2000]}")
        return response.json()

    def rename_spreadsheet(self, spreadsheet_id: str, title: str) -> None:
        response = self.session.post(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}:batchUpdate",
            json={"requests": [{"updateSpreadsheetProperties": {
                "properties": {"title": title, "locale": "ru_RU"},
                "fields": "title,locale",
            }}]},
        )
        if response.status_code != 200:
            raise RuntimeError(f"rename failed: {response.status_code} {response.text[:2000]}")


def rgb(hex_color: str) -> dict:
    value = hex_color.lstrip("#")
    return {channel: int(value[i * 2:i * 2 + 2], 16) / 255 for i, channel in enumerate(("red", "green", "blue"), start=0)}


def cell_format(**kwargs) -> dict:
    fmt: dict = {}
    if "bg" in kwargs:
        fmt["backgroundColor"] = rgb(kwargs.pop("bg"))
    if "fg" in kwargs:
        fmt.setdefault("textFormat", {})["foregroundColor"] = rgb(kwargs.pop("fg"))
    for key in ("bold", "italic", "fontSize", "fontFamily"):
        if key in kwargs:
            fmt.setdefault("textFormat", {})[key] = kwargs.pop(key)
    for key in ("horizontalAlignment", "verticalAlignment", "wrapStrategy"):
        if key in kwargs:
            fmt[key] = kwargs.pop(key)
    if kwargs:
        raise TypeError(f"unknown format keys: {kwargs}")
    return fmt


def repeat(range_: dict, fmt: dict, fields: str | None = None) -> dict:
    if fields is None:
        fields = "userEnteredFormat(" + ",".join(fmt.keys()) + ")"
    return {"repeatCell": {"range": range_, "cell": {"userEnteredFormat": fmt}, "fields": fields}}


def grid(sheet_id: int, start_row: int, end_row: int, start_col: int = 0, end_col: int = SHEET_COLS) -> dict:
    return {"sheetId": sheet_id, "startRowIndex": start_row, "endRowIndex": end_row,
            "startColumnIndex": start_col, "endColumnIndex": end_col}


def build(credentials_path: str, spreadsheet_id: str) -> None:
    api = Sheets(credentials_path)
    meta = api.get(spreadsheet_id)
    first = meta["sheets"][0]["properties"]
    first_id = first["sheetId"]

    api.rename_spreadsheet(spreadsheet_id, "01. Договоры и обязательства")

    # Rename the first tab and add the service tabs.
    requests_: list[dict] = [
        {"updateSheetProperties": {
            "properties": {"sheetId": first_id, "title": "Договоры",
                           "gridProperties": {"rowCount": SHEET_ROWS, "columnCount": SHEET_COLS,
                                              "frozenRowCount": 4, "frozenColumnCount": 1}},
            "fields": "title,gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)",
        }},
    ]
    existing = {sheet["properties"]["title"] for sheet in meta["sheets"]}
    for title, index in (("Сводка", 1), ("Справочники", 2), ("Инструкция", 3)):
        if title in existing:
            continue
        requests_.append({"addSheet": {"properties": {
            "title": title, "index": index,
            "gridProperties": {"rowCount": 60, "columnCount": 12},
        }}})
    api.batch(spreadsheet_id, requests_)

    # Re-read to get new sheet ids.
    meta = api.get(spreadsheet_id)
    ids = {sheet["properties"]["title"]: sheet["properties"]["sheetId"] for sheet in meta["sheets"]}
    data_id = ids["Договоры"]
    summary_id = ids["Сводка"]
    refs_id = ids["Справочники"]
    help_id = ids["Инструкция"]

    # Clear old values in the data area and write the table.
    values = [
        ["", TITLE, *([""] * (SHEET_COLS - 2))],
        ["", SUBTITLE, *([""] * (SHEET_COLS - 2))],
        ["ID", "Стороны и предмет", "", "", "", "", "Суммы и сроки", "", "", "", "",
         "Исполнение", "", "", "", "", "Ответственность", "", "", ""],
        HEADERS,
    ]
    for row in DATA:
        record = [""] * SHEET_COLS
        record[COL["ID"]] = row[0]
        record[COL["№ договора"]] = row[1]
        record[COL["Контрагент"]] = row[2]
        record[COL["Роль"]] = row[3]
        record[COL["Предмет"]] = row[4]
        record[COL["Тип"]] = row[5]
        record[COL["Сумма, ₽"]] = row[6]
        record[COL["Начало"]] = row[7]
        record[COL["Срок исполнения"]] = row[8]
        record[COL["Дата факта"]] = row[9] or ""
        record[COL["Просрочка, дн."]] = f'=IF(OR($I{len(values) + 1}="";$M{len(values) + 1}="Закрыт");"";MAX(0;TODAY()-$I{len(values) + 1}))'
        record[COL["Этап"]] = row[10]
        record[COL["Статус"]] = row[11]
        record[COL["Ответственный"]] = row[12]
        record[COL["Документ"]] = row[13]
        record[COL["Комментарий"]] = row[14]
        record[COL["Пеня, %/день"]] = row[15]
        record[COL["Штраф, ₽"]] = f'=IF(OR($G{len(values) + 1}="";$Q{len(values) + 1}="";$K{len(values) + 1}="");"";ROUND($G{len(values) + 1}*$Q{len(values) + 1}/100*$K{len(values) + 1};2))'
        record[COL["Риск"]] = row[16]
        record[COL["Следующее действие"]] = row[17]
        values.append(record)

    api.values(spreadsheet_id, [{
        "range": f"Договоры!A1:T{len(values)}",
        "values": values,
    }])

    # Summary and reference sheets.
    summary_values = [
        ["СВОДКА ПО ДОГОВОРАМ", "", "", ""],
        ["", "", "", ""],
        ["Показатель", "Значение", "Что значит", ""],
        ["Всего договоров", "=COUNTA(Договоры!A5:A)", "Активные и закрытые записи", ""],
        ["Сумма портфеля, ₽", "=SUM(Договоры!G5:G)", "Сумма всех договоров", ""],
        ["Просрочено", '=COUNTIF(Договоры!M5:M;"Просрочен")', "Срок прошёл, работа не закрыта", ""],
        ["Штрафы и пени, ₽", "=SUM(Договоры!R5:R)", "Расчёт по пене и дням просрочки", ""],
        ["Ближайшие 7 дней", '=COUNTIFS(Договоры!I5:I;">="&TODAY();Договоры!I5:I;"<="&TODAY()+7;Договоры!M5:M;"<>Закрыт")', "Срок наступает на неделе", ""],
        ["Без ответственного", '=SUMPRODUCT((Договоры!A5:A<>"")*(Договоры!N5:N=""))', "Не назначен owner", ""],
        ["", "", "", ""],
        ["Статус", "Количество", "Сумма, ₽", ""],
        ["В работе", '=COUNTIF(Договоры!M5:M;"В работе")', '=SUMIFS(Договоры!G5:G;Договоры!M5:M;"В работе")', ""],
        ["Просрочен", '=COUNTIF(Договоры!M5:M;"Просрочен")', '=SUMIFS(Договоры!G5:G;Договоры!M5:M;"Просрочен")', ""],
        ["Закрыт", '=COUNTIF(Договоры!M5:M;"Закрыт")', '=SUMIFS(Договоры!G5:G;Договоры!M5:M;"Закрыт")', ""],
        ["Расторгнут", '=COUNTIF(Договоры!M5:M;"Расторгнут")', '=SUMIFS(Договоры!G5:G;Договоры!M5:M;"Расторгнут")', ""],
    ]
    refs_values = [
        ["Роли", "Типы", "Этапы", "Статусы", "Риски"],
        *[list(row) for row in zip(ROLES, TYPES, STAGES, STATUSES, RISKS)],
    ]
    help_values = [
        ["КАК ЗАПОЛНЯТЬ ЛИСТ «ДОГОВОРЫ»", "", "", ""],
        ["", "", "", ""],
        ["1", "Одна строка = один договор. Не объединяйте ячейки в данных.", "", ""],
        ["2", "ID не меняйте: по нему связываются платежи, задачи и документы.", "", ""],
        ["3", "Даты — в формате ДД.ММ.ГГГГ. Суммы — числами, без «₽» в ячейке.", "", ""],
        ["4", "Роль, тип, этап, статус и риск выбирайте из выпадающего списка.", "", ""],
        ["5", "«Пеня, %/день» — доля процента в день: 0,1 = 0,1% в день.", "", ""],
        ["6", "«Просрочка» и «Штраф» считаются формулами. Не перезаписывайте их.", "", ""],
        ["7", "Новые строки добавляйте ниже последней. Итоги внутрь данных не вставляйте.", "", ""],
        ["8", "После изменений нажмите «Обновить» в платформе.", "", ""],
        ["", "", "", ""],
        ["СТАТУСЫ", "", "", ""],
        ["В работе", "Срок ещё не наступил или работа идёт.", "", ""],
        ["Просрочен", "Срок прошёл, обязательство не закрыто.", "", ""],
        ["Закрыт", "Обязательство исполнено, акт подписан.", "", ""],
        ["Расторгнут", "Договор прекращён, исполнение не требуется.", "", ""],
    ]
    api.values(spreadsheet_id, [
        {"range": "Сводка!A1:D20", "values": summary_values},
        {"range": "Справочники!A1:E20", "values": refs_values},
        {"range": "Инструкция!A1:D20", "values": help_values},
    ])

    # Formatting.
    fmt_requests: list[dict] = []
    # Data sheet title/subtitle/groups/header.
    fmt_requests += [
        {"mergeCells": {"range": grid(data_id, 0, 1, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(data_id, 1, 2, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        repeat(grid(data_id, 0, 1, 1, SHEET_COLS), cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14,
                                                             verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 1, SHEET_COLS), cell_format(bg="#F3E7DC", fg="#3A3530", fontSize=10,
                                                             verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 0, 1, 0, 1), cell_format(bg="#1F1E1C", fg="#E4592B", bold=True, fontSize=14,
                                                     horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 0, 1), cell_format(bg="#F3E7DC", fg="#3A3530"),
               "userEnteredFormat(backgroundColor,textFormat)"),
    ]
    for title, start, end in GROUPS:
        merge_start = max(start, 1)
        if merge_start >= end:
            continue
        fmt_requests.append({"mergeCells": {"range": grid(data_id, 2, 3, merge_start, end), "mergeType": "MERGE_ALL"}})
        fmt_requests.append(repeat(grid(data_id, 2, 3, merge_start, end),
                                   cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                                               horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                                   "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
    fmt_requests.append(repeat(grid(data_id, 2, 3, 0, 1),
                               cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
    fmt_requests += [
        repeat(grid(data_id, 3, 4), cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=9,
                                               horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        # Data body: white background, thin bottom border, top alignment.
        repeat(grid(data_id, 4, SHEET_ROWS), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=9,
                                                         verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        {"updateBorders": {"range": grid(data_id, 3, SHEET_ROWS), "bottom": {"style": "SOLID", "color": rgb("#D9D2C7")}}},
        # Number formats.
        repeat(grid(data_id, 4, SHEET_ROWS, COL["Сумма, ₽"], COL["Сумма, ₽"] + 1),
               {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
        repeat(grid(data_id, 4, SHEET_ROWS, COL["Пеня, %/день"], COL["Пеня, %/день"] + 1),
               {"numberFormat": {"type": "NUMBER", "pattern": "0.0"}},
               "userEnteredFormat.numberFormat"),
        repeat(grid(data_id, 4, SHEET_ROWS, COL["Штраф, ₽"], COL["Штраф, ₽"] + 1),
               {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
    ]
    for name in ("Начало", "Срок исполнения", "Дата факта"):
        idx = COL[name]
        fmt_requests.append(repeat(grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
                                   {"numberFormat": {"type": "DATE", "pattern": "DD.MM.YYYY"}},
                                   "userEnteredFormat.numberFormat"))
    # Column widths.
    widths = {
        "ID": 130, "№ договора": 110, "Контрагент": 190, "Роль": 100, "Предмет": 230,
        "Тип": 120, "Сумма, ₽": 130, "Начало": 100, "Срок исполнения": 115, "Дата факта": 100,
        "Просрочка, дн.": 95, "Этап": 115, "Статус": 110, "Ответственный": 150,
        "Документ": 150, "Комментарий": 190, "Пеня, %/день": 100, "Штраф, ₽": 120,
        "Риск": 100, "Следующее действие": 190,
    }
    for name, width in widths.items():
        idx = COL[name]
        fmt_requests.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    # Row heights.
    for row, height in ((0, 40), (1, 30), (2, 28), (3, 42)):
        fmt_requests.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})
    # Data validation.
    validations = [
        ("Роль", ROLES, "Справочники!$A$2:$A$10"),
        ("Тип", TYPES, "Справочники!$B$2:$B$10"),
        ("Этап", STAGES, "Справочники!$C$2:$C$10"),
        ("Статус", STATUSES, "Справочники!$D$2:$D$10"),
        ("Риск", RISKS, "Справочники!$E$2:$E$10"),
    ]
    for name, _, ref in validations:
        idx = COL[name]
        fmt_requests.append({"setDataValidation": {
            "range": grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
            "rule": {"condition": {"type": "ONE_OF_RANGE", "values": [{"userEnteredValue": "=" + ref}]},
                     "showCustomUi": True, "strict": True},
        }})
    # Conditional formatting.
    cf = [
        (grid(data_id, 4, SHEET_ROWS, COL["Срок исполнения"], COL["Срок исполнения"] + 1),
         '=AND($I5<>"";$M5<>"Закрыт";$I5<TODAY())', "#F8D7DA", "#8A1C1C"),
        (grid(data_id, 4, SHEET_ROWS, COL["Срок исполнения"], COL["Срок исполнения"] + 1),
         '=AND($I5<>"";$M5<>"Закрыт";$I5>=TODAY();$I5<=TODAY()+7)', "#FCE8C8", "#7A4A00"),
        (grid(data_id, 4, SHEET_ROWS, COL["Просрочка, дн."], COL["Просрочка, дн."] + 1),
         '=AND($K5<>"";$K5>0)', "#F8D7DA", "#8A1C1C"),
        (grid(data_id, 4, SHEET_ROWS, COL["Статус"], COL["Статус"] + 1),
         '=$M5="Просрочен"', "#F8D7DA", "#8A1C1C"),
        (grid(data_id, 4, SHEET_ROWS, COL["Статус"], COL["Статус"] + 1),
         '=$M5="Закрыт"', "#D9EAD3", "#274E13"),
    ]
    for range_, formula, bg, fg in cf:
        fmt_requests.append({"addConditionalFormatRule": {"rule": {
            "ranges": [range_],
            "booleanRule": {"condition": {"type": "CUSTOM_FORMULA", "values": [{"userEnteredValue": formula}]},
                            "format": {"backgroundColor": rgb(bg), "textFormat": {"foregroundColor": rgb(fg)}}},
        }, "index": 0}})

    # Summary formatting.
    fmt_requests += [
        {"mergeCells": {"range": grid(summary_id, 0, 1, 0, 4), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 0, 1, 0, 4), cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 2, 3, 0, 3), cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 3, 10, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 10, 11, 0, 3), cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 11, 15, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 3, 9, 1, 2), {"numberFormat": {"type": "NUMBER", "pattern": "#,##0"}},
               "userEnteredFormat.numberFormat"),
        repeat(grid(summary_id, 4, 5, 1, 2), {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
        repeat(grid(summary_id, 6, 7, 1, 2), {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
    ]
    for row in range(11, 15):
        fmt_requests.append(repeat(grid(summary_id, row, row + 1, 2, 3),
                                   {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
                                   "userEnteredFormat.numberFormat"))
    for idx, width in ((0, 220), (1, 160), (2, 220), (3, 180)):
        fmt_requests.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})

    # Reference/instruction formatting.
    fmt_requests += [
        repeat(grid(refs_id, 0, 1, 0, 5), cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(refs_id, 1, 20, 0, 5), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        {"mergeCells": {"range": grid(help_id, 0, 1, 0, 4), "mergeType": "MERGE_ALL"}},
        repeat(grid(help_id, 0, 1, 0, 4), cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(help_id, 2, 10, 0, 4), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10, wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy)"),
        repeat(grid(help_id, 11, 12, 0, 4), cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(help_id, 12, 16, 0, 4), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10, wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy)"),
    ]
    for idx, width in ((0, 40), (1, 520), (2, 300), (3, 200)):
        fmt_requests.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})

    # Make the run idempotent: skip merges that already exist and replace
    # conditional-format rules instead of stacking duplicates.
    layout = api.layout(spreadsheet_id)
    existing_merges: dict[int, set[tuple[int, int, int, int]]] = {}
    cf_deletes: list[dict] = []
    for sheet in layout:
        sid = sheet["properties"]["sheetId"]
        existing_merges[sid] = {
            (m["startRowIndex"], m["endRowIndex"], m["startColumnIndex"], m["endColumnIndex"])
            for m in sheet.get("merges", [])
        }
        for _ in sheet.get("conditionalFormats", []):
            cf_deletes.append({"deleteConditionalFormatRule": {"sheetId": sid, "index": 0}})

    filtered: list[dict] = []
    for request in fmt_requests:
        if "mergeCells" in request:
            r = request["mergeCells"]["range"]
            key = (r["startRowIndex"], r["endRowIndex"], r["startColumnIndex"], r["endColumnIndex"])
            if key in existing_merges.get(r["sheetId"], set()):
                continue
        filtered.append(request)

    api.batch(spreadsheet_id, cf_deletes + filtered)
    print(f"T1 built: https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", required=True)
    parser.add_argument("--spreadsheet", required=True)
    args = parser.parse_args()
    build(args.credentials, args.spreadsheet)


if __name__ == "__main__":
    main()
