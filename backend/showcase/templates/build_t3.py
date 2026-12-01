"""Build the T3 «Люди и допуски» Google Sheet.

Usage:
  python build_t3.py \
    --credentials "/path/to/credentials.json" \
    --spreadsheet "1r5tzGfjcCSUuGJmzHOJihdX3Jq29WfBEjXrcvLWokUU"

One row per employee, five document types, live summary tab. The service
account must have Editor access. Re-running clears the data areas and rewrites
them; applies layout through apply_layout so merges and conditional-format
rules are never duplicated.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from sheets_helpers import Sheets, apply_layout, cell_format, grid, repeat, rgb  # noqa: E402

TITLE = "ЛЮДИ И ДОПУСКИ"
SUBTITLE = ("Одна строка = один сотрудник. Даты — ДД.ММ.ГГГГ. Красный — документ просрочен, "
            "жёлтый — истекает в 30 дней, зелёный — действует, серый — документа нет. "
            "Формулы на листе «Сводка» не перезаписывайте.")

HEADERS = [
    "Табельный №", "ФИО", "Подразделение", "Должность", "Дата приёма",
    "Медосмотр №", "Медосмотр до",
    "Охрана труда №", "Охрана труда до",
    "Пожарная безопасность №", "Пожарная безопасность до",
    "Проф. допуск №", "Проф. допуск до",
    "Спецтехника №", "Спецтехника до",
    "Ответственный", "Комментарий",
]

GROUPS = [
    ("Сотрудник", 0, 5),
    ("Медосмотр", 5, 7),
    ("Охрана труда", 7, 9),
    ("Пожарная безопасность", 9, 11),
    ("Проф. допуск", 11, 13),
    ("Спецтехника", 13, 15),
    ("Контроль", 15, 17),
]

COL = {name: i for i, name in enumerate(HEADERS)}
DEPARTMENTS = ["Служба эксплуатации", "Производственный участок", "Операционный отдел",
               "Контроль качества", "Логистика"]
DOC_TYPES = ["Медосмотр", "Охрана труда", "Пожарная безопасность", "Проф. допуск", "Спецтехника"]
OWNERS = ["Алина Ветрова", "Мирон Соснов", "Кира Ясенева", "Роман Камышев", "Дина Рябинова"]
EXPIRY_COLS = [COL["Медосмотр до"], COL["Охрана труда до"], COL["Пожарная безопасность до"],
               COL["Проф. допуск до"], COL["Спецтехника до"]]
DOC_NUMBER_COLS = [COL["Медосмотр №"], COL["Охрана труда №"], COL["Пожарная безопасность №"],
                   COL["Проф. допуск №"], COL["Спецтехника №"]]
DATE_COLS = [COL["Дата приёма"], *EXPIRY_COLS]

# (таб. №, ФИО, подразделение, должность, дата приёма,
#  медосмотр №, до, охрана труда №, до, пожарная безопасность №, до,
#  проф. допуск №, до, спецтехника №, до, ответственный, комментарий)
DATA = [
    (1001, "Иван Петров", "Служба эксплуатации", "Инженер по эксплуатации", "2021-03-15",
     "М-1042", "2027-04-18", "ОТ-2210", "2026-12-20", "ПБ-1180", "2027-03-10",
     "ПД-0471", "2026-11-14", "СТ-0290", "2027-06-01", "Алина Ветрова",
     "Проф. допуск просрочен — заявка на продление от 24.11"),
    (1002, "Мария Соколова", "Операционный отдел", "Оператор", "2022-07-04",
     "М-1055", "2027-02-11", "ОТ-2215", "2027-05-30", "ПБ-1192", "2026-12-29",
     "ПД-0478", "2027-09-15", "", "", "Мирон Соснов",
     "Допуск на спецтехнику не оформлен"),
    (1003, "Сергей Кузнецов", "Производственный участок", "Мастер участка", "2019-11-11",
     "М-1009", "2026-10-30", "ОТ-2198", "2026-12-15", "ПБ-1160", "2027-01-20",
     "ПД-0455", "2027-02-28", "СТ-0281", "2027-08-12", "Кира Ясенева",
     "Медосмотр просрочен, запись на 08.12"),
    (1004, "Елена Морозова", "Контроль качества", "Лаборант", "2023-02-20",
     "М-1077", "2027-06-14", "ОТ-2240", "2026-11-25", "ПБ-1205", "2027-04-05",
     "", "", "", "", "Дина Рябинова",
     "Проф. допуск и спецтехника отсутствуют"),
    (1005, "Дмитрий Орлов", "Логистика", "Водитель погрузчика", "2020-05-18",
     "М-1021", "2027-01-08", "ОТ-2202", "2027-07-19", "ПБ-1171", "2026-12-31",
     "ПД-0463", "2027-03-22", "СТ-0295", "2026-12-10", "Роман Камышев",
     "Продлить допуск на погрузчик до 10.12"),
    (1006, "Анна Волкова", "Операционный отдел", "Специалист по расчётам", "2024-09-02",
     "М-1090", "2027-09-01", "ОТ-2265", "2027-10-12", "ПБ-1220", "2027-08-30",
     "ПД-0490", "2027-11-05", "", "", "Алина Ветрова", ""),
    (1007, "Павел Никитин", "Служба эксплуатации", "Электрик", "2018-08-27",
     "М-0987", "2026-09-12", "ОТ-2175", "2026-12-05", "ПБ-1145", "2026-12-22",
     "ПД-0440", "2027-01-15", "СТ-0270", "2027-05-09", "Кира Ясенева",
     "Медосмотр просрочен, ОТ и ПБ продлеваем"),
    (1008, "Ольга Зайцева", "Производственный участок", "Оператор линии", "2022-12-12",
     "М-1068", "2027-03-30", "ОТ-2228", "2027-06-25", "ПБ-1201", "2026-11-30",
     "ПД-0482", "2026-12-28", "СТ-0301", "2027-09-18", "Мирон Соснов",
     "ПБ просрочена, проф. допуск истекает"),
    (1009, "Артём Лебедев", "Логистика", "Кладовщик", "2021-06-07",
     "М-1034", "2027-05-16", "", "", "ПБ-1188", "2027-02-14",
     "ПД-0469", "2027-04-27", "СТ-0288", "2026-12-19", "Роман Камышев",
     "Охрана труда не пройдена"),
    (1010, "Наталья Егорова", "Контроль качества", "Инженер по качеству", "2023-10-04",
     "М-1081", "2026-12-27", "ОТ-2252", "2027-01-30", "ПБ-1212", "2027-11-20",
     "ПД-0495", "2027-06-12", "", "", "Дина Рябинова",
     "Медосмотр истекает, запись на 15.12"),
]

DATA_START = 5          # 1-based first data row
SHEET_ROWS = 200
SHEET_COLS = len(HEADERS)
LAST_ROW = DATA_START + len(DATA) - 1

GRAPHITE = "#1F1E1C"
ORANGE = "#E4592B"
CREAM = "#F3E7DC"
BODY = "#FFFFFF"
BODY_ALT = "#FAF7F2"
BORDER = "#D9D2C7"
GREY = "#8A8172"
CF_RED = ("#F8D7DA", "#8A1C1C")
CF_AMBER = ("#FCE8C8", "#7A4A00")
CF_GREEN = ("#DCEEDD", "#1F4E2A")
CF_MISSING = ("#F0ECE4", "#6B6259")


def col_letter(index: int) -> str:
    letters = ""
    index += 1
    while index:
        index, remainder = divmod(index - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


EXPIRY_LETTERS = [col_letter(c) for c in EXPIRY_COLS]
NUMBER_LETTERS = [col_letter(c) for c in DOC_NUMBER_COLS]

RANGE_START = DATA_START
RANGE_END = SHEET_ROWS


def expired_sum_terms(rng_row_start: int = RANGE_START, rng_row_end: int = RANGE_END) -> str:
    return "+".join(
        f'(Сотрудники!${c}${rng_row_start}:${c}${rng_row_end}<>"")'
        f'*(Сотрудники!${c}${rng_row_start}:${c}${rng_row_end}<TODAY())'
        for c in EXPIRY_LETTERS
    )


def expiring_sum_terms(rng_row_start: int = RANGE_START, rng_row_end: int = RANGE_END) -> str:
    return "+".join(
        f'(Сотрудники!${c}${rng_row_start}:${c}${rng_row_end}<>"")'
        f'*(Сотрудники!${c}${rng_row_start}:${c}${rng_row_end}>=TODAY())'
        f'*(Сотрудники!${c}${rng_row_start}:${c}${rng_row_end}<=TODAY()+30)'
        for c in EXPIRY_LETTERS
    )


def missing_single(prefix: str = "Сотрудники!") -> str:
    return "+".join(
        f'COUNTIFS({prefix}$A${RANGE_START}:$A${RANGE_END};"<>";'
        f'{prefix}${c}${RANGE_START}:${c}${RANGE_END};"")'
        for c in NUMBER_LETTERS
    )


def missing_by_dept(criteria: str) -> str:
    return "+".join(
        f'COUNTIFS(Сотрудники!$C${RANGE_START}:$C${RANGE_END};{criteria};'
        f'Сотрудники!${c}${RANGE_START}:${c}${RANGE_END};"")'
        for c in NUMBER_LETTERS
    )


def summary_values() -> list[list]:
    body_start, body_end = RANGE_START, RANGE_END
    expired_total = (f'=SUMPRODUCT((Сотрудники!$A${body_start}:$A${body_end}<>"")*'
                     f'(({expired_sum_terms()})>0))')
    expiring_total = (f'=SUMPRODUCT((Сотрудники!$A${body_start}:$A${body_end}<>"")*'
                      f'(({expiring_sum_terms()})>0))')
    rows: list[list] = [
        ["СВОДКА: ЛЮДИ И ДОПУСКИ", "", "", "", ""],
        ["Считается автоматически по листу «Сотрудники». Просрочено и истекает — число сотрудников, "
         "пропуски — число отсутствующих документов.", "", "", "", ""],
        ["", "", "", "", ""],
        ["Показатель", "Значение", "Что значит", "", ""],
        ["Всего сотрудников", f'=COUNTA(Сотрудники!$A${body_start}:$A${body_end})',
         "Активные записи в таблице", "", ""],
        ["Просрочено", expired_total, "Есть хотя бы один документ с истёкшим сроком", "", ""],
        ["Истекает в 30 дней", expiring_total, "Срок документа наступает в ближайшие 30 дней", "", ""],
        ["Пропусков документов", f"={missing_single()}", "Пустой № или дата — документа нет", "", ""],
        ["", "", "", "", ""],
        ["", "", "", "", ""],
        ["ПО ПОДРАЗДЕЛЕНИЯМ", "", "", "", ""],
        ["Подразделение", "Сотрудников", "Просрочено", "Истекает в 30 дней", "Пропусков"],
    ]
    for row_index, dept in enumerate(DEPARTMENTS):
        r = 13 + row_index
        rows.append([
            dept,
            f'=COUNTIF(Сотрудники!$C${body_start}:$C${body_end};$A{r})',
            f'=SUMPRODUCT((Сотрудники!$C${body_start}:$C${body_end}=$A{r})*(({expired_sum_terms()})>0))',
            f'=SUMPRODUCT((Сотрудники!$C${body_start}:$C${body_end}=$A{r})*(({expiring_sum_terms()})>0))',
            f'={missing_by_dept(f"$A{r}")}',
        ])
    rows.append(["", "", "", "", ""])
    rows.append(["Красный — документ просрочен · Жёлтый — истекает в 30 дней · "
                 "Зелёный — действует · Серый — документа нет", "", "", "", ""])
    return rows


def instruction_values() -> list[list]:
    steps = [
        "Одна строка = один сотрудник. Новые строки добавляйте только ниже последней.",
        "Табельный № уникален и не меняется: по нему сотрудник связывается с платформой.",
        "Подразделение выбирайте из выпадающего списка — по нему считается сводка.",
        "Для каждого допуска заполняйте № документа и дату «до». Пустая ячейка = документа нет.",
        "Даты вводите как ДД.ММ.ГГГГ: формат ячеек уже настроен.",
        "Цвет срока считается формулой от TODAY(): красный — просрочен, жёлтый — 30 дней, зелёный — действует.",
        "Пропуски и просрочки на листе «Сводка» считаются автоматически, формулы не перезаписывайте.",
        "Списки подразделений и ответственных ведите на листе «Справочники».",
    ]
    rows: list[list] = [
        ["КАК ЗАПОЛНЯТЬ ЛИСТ «СОТРУДНИКИ»", "", ""],
        ["Пять допусков на сотрудника: медосмотр, охрана труда, пожарная безопасность, "
         "проф. допуск, спецтехника.", "", ""],
        ["", "", ""],
    ]
    for i, text in enumerate(steps, start=1):
        rows.append([str(i), text, ""])
    rows += [["", "", ""], ["ЦВЕТА СРОКОВ", "", ""]]
    rows += [
        ["Просрочен", "Срок документа раньше сегодняшней даты — сотрудника нельзя допускать к работе.", ""],
        ["Истекает в 30 дней", "Срок наступает в ближайший месяц — запланируйте продление.", ""],
        ["Действует", "До окончания срока больше 30 дней.", ""],
        ["Нет документа", "Ячейка пуста: документ не оформлен или не внесён в таблицу.", ""],
    ]
    return rows


def reference_values() -> list[list]:
    rows = [["Подразделения", "Документы", "Ответственные", "Статусы сроков"]]
    statuses = ["Действует", "Истекает в 30 дней", "Просрочен", "Нет документа"]
    for i in range(max(len(DEPARTMENTS), len(DOC_TYPES), len(OWNERS))):
        rows.append([
            DEPARTMENTS[i] if i < len(DEPARTMENTS) else "",
            DOC_TYPES[i] if i < len(DOC_TYPES) else "",
            OWNERS[i] if i < len(OWNERS) else "",
            statuses[i] if i < len(statuses) else "",
        ])
    return rows


def clear_ranges(api: Sheets, spreadsheet_id: str) -> None:
    response = api.session.post(
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values:batchClear",
        json={"ranges": ["Сотрудники!A1:Q220", "Сводка!A1:E30",
                         "Справочники!A1:D20", "Инструкция!A1:C30"]},
    )
    if response.status_code != 200:
        raise RuntimeError(f"clear failed: {response.status_code} {response.text[:1000]}")


def build(credentials_path: str, spreadsheet_id: str) -> None:
    api = Sheets(credentials_path)
    meta = api.get(spreadsheet_id)
    first = meta["sheets"][0]["properties"]
    first_id = first["sheetId"]

    api.rename_spreadsheet(spreadsheet_id, "03. Люди и допуски")

    existing = {sheet["properties"]["title"] for sheet in meta["sheets"]}
    requests_: list[dict] = [
        {"updateSheetProperties": {
            "properties": {
                "sheetId": first_id, "title": "Сотрудники", "tabColor": rgb(ORANGE),
                "gridProperties": {"rowCount": SHEET_ROWS, "columnCount": SHEET_COLS,
                                   "frozenRowCount": 4, "frozenColumnCount": 1},
            },
            "fields": "title,tabColor,gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)",
        }},
    ]
    for title, index, tab in (("Сводка", 1, GRAPHITE), ("Справочники", 2, GREY), ("Инструкция", 3, GREY)):
        if title in existing:
            continue
        requests_.append({"addSheet": {"properties": {
            "title": title, "index": index, "tabColor": rgb(tab),
            "gridProperties": {"rowCount": 60, "columnCount": 12},
        }}})
    api.batch(spreadsheet_id, requests_)

    meta = api.get(spreadsheet_id)
    ids = {sheet["properties"]["title"]: sheet["properties"]["sheetId"] for sheet in meta["sheets"]}
    data_id, summary_id = ids["Сотрудники"], ids["Сводка"]
    refs_id, help_id = ids["Справочники"], ids["Инструкция"]

    clear_ranges(api, spreadsheet_id)

    # --- Values -----------------------------------------------------------
    values: list[list] = [
        ["", TITLE] + [""] * (SHEET_COLS - 2),
        ["", SUBTITLE] + [""] * (SHEET_COLS - 2),
    ]
    group_row = [""] * SHEET_COLS
    group_row[0] = "№"
    for name, start, end in GROUPS:
        group_row[start if start > 0 else 1] = name
    values.append(group_row)
    values.append(HEADERS)
    for record in DATA:
        row = ["" if value is None else value for value in record]
        values.append(row + [""] * (SHEET_COLS - len(row)))

    api.values(spreadsheet_id, [{
        "range": f"Сотрудники!A1:Q{len(values)}",
        "values": values,
    }])
    api.values(spreadsheet_id, [
        {"range": "Сводка!A1:E30", "values": summary_values()},
        {"range": "Справочники!A1:D20", "values": reference_values()},
        {"range": "Инструкция!A1:C30", "values": instruction_values()},
    ])

    # --- Formatting -------------------------------------------------------
    fmt: list[dict] = []

    # Title band: starts at column B, A stays free for the frozen ID column.
    fmt += [
        {"mergeCells": {"range": grid(data_id, 0, 1, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(data_id, 1, 2, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        repeat(grid(data_id, 0, 1, 1, SHEET_COLS),
               cell_format(bg=GRAPHITE, fg="#FFFFFF", bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 1, SHEET_COLS),
               cell_format(bg=CREAM, fg="#3A3530", fontSize=10, verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 0, 1, 0, 1),
               cell_format(bg=GRAPHITE, fg=ORANGE, bold=True, fontSize=14,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 0, 1), cell_format(bg=CREAM, fg="#3A3530"),
               "userEnteredFormat(backgroundColor,textFormat)"),
    ]

    # Group headers: A gets its own label, merges start at B.
    for name, start, end in GROUPS:
        merge_start = max(start, 1)
        if merge_start >= end:
            continue
        fmt.append({"mergeCells": {"range": grid(data_id, 2, 3, merge_start, end), "mergeType": "MERGE_ALL"}})
        fmt.append(repeat(grid(data_id, 2, 3, merge_start, end),
                          cell_format(bg=ORANGE, fg="#FFFFFF", bold=True, fontSize=10,
                                      horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                          "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
    fmt.append(repeat(grid(data_id, 2, 3, 0, 1),
                      cell_format(bg=ORANGE, fg="#FFFFFF", bold=True, fontSize=10,
                                  horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                      "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))

    fmt += [
        repeat(grid(data_id, 3, 4),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 4, SHEET_ROWS),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=9, verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        {"updateBorders": {"range": grid(data_id, 3, SHEET_ROWS),
                           "bottom": {"style": "SOLID", "color": rgb(BORDER)}}},
        {"updateBorders": {"range": grid(data_id, 3, 4),
                           "bottom": {"style": "SOLID", "color": rgb(GRAPHITE)}}},
    ]
    # Alternating light rows inside the table only.
    for row_index in range(4, LAST_ROW):
        if (row_index + 1) % 2 == 0:
            fmt.append(repeat(grid(data_id, row_index, row_index + 1),
                              cell_format(bg=BODY_ALT, fg=GRAPHITE, fontSize=9,
                                          verticalAlignment="TOP", wrapStrategy="WRAP"),
                              "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"))
    # Date formats.
    for idx in DATE_COLS:
        fmt.append(repeat(grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
                          {"numberFormat": {"type": "DATE", "pattern": "DD.MM.YYYY"}},
                          "userEnteredFormat.numberFormat"))
    # ID alignment: keep the banding, only touch alignment.
    fmt.append(repeat(grid(data_id, 4, SHEET_ROWS, 0, 1),
                      {"horizontalAlignment": "CENTER", "verticalAlignment": "TOP"},
                      "userEnteredFormat(horizontalAlignment,verticalAlignment)"))
    # Column widths.
    widths = {
        "Табельный №": 90, "ФИО": 195, "Подразделение": 185, "Должность": 190, "Дата приёма": 102,
        "Медосмотр №": 108, "Медосмотр до": 104,
        "Охрана труда №": 112, "Охрана труда до": 104,
        "Пожарная безопасность №": 128, "Пожарная безопасность до": 104,
        "Проф. допуск №": 110, "Проф. допуск до": 104,
        "Спецтехника №": 108, "Спецтехника до": 104,
        "Ответственный": 150, "Комментарий": 210,
    }
    for name, width in widths.items():
        idx = COL[name]
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 40), (1, 48), (2, 28), (3, 52)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # Department dropdown.
    fmt.append({"setDataValidation": {
        "range": grid(data_id, 4, SHEET_ROWS, COL["Подразделение"], COL["Подразделение"] + 1),
        "rule": {"condition": {"type": "ONE_OF_RANGE",
                               "values": [{"userEnteredValue": "=Справочники!$A$2:$A$6"}]},
                 "showCustomUi": True, "strict": True},
    }})

    # Conditional formatting on every expiry column.
    for idx in EXPIRY_COLS:
        letter = col_letter(idx)
        rng = grid(data_id, 4, SHEET_ROWS, idx, idx + 1)
        rules = [
            (f'=AND($A5<>"";${letter}5="")', *CF_MISSING),
            (f'=AND(${letter}5<>"";${letter}5>TODAY()+30)', *CF_GREEN),
            (f'=AND(${letter}5<>"";${letter}5>=TODAY();${letter}5<=TODAY()+30)', *CF_AMBER),
            (f'=AND(${letter}5<>"";${letter}5<TODAY())', *CF_RED),
        ]
        for formula, bg, fg in rules:
            fmt.append({"addConditionalFormatRule": {"rule": {
                "ranges": [rng],
                "booleanRule": {
                    "condition": {"type": "CUSTOM_FORMULA", "values": [{"userEnteredValue": formula}]},
                    "format": {"backgroundColor": rgb(bg), "textFormat": {"foregroundColor": rgb(fg)}},
                },
            }, "index": 0}})

    # --- Summary sheet ----------------------------------------------------
    fmt += [
        {"mergeCells": {"range": grid(summary_id, 0, 1, 0, 5), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 1, 2, 0, 5), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 0, 1, 0, 5),
               cell_format(bg=GRAPHITE, fg="#FFFFFF", bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 1, 2, 0, 5),
               cell_format(bg=CREAM, fg="#3A3530", fontSize=10, wrapStrategy="WRAP", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"),
        {"mergeCells": {"range": grid(summary_id, 3, 4, 2, 5), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 4, 5, 2, 5), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 5, 6, 2, 5), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 6, 7, 2, 5), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(summary_id, 7, 8, 2, 5), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 3, 4, 0, 5),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10,
                           verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 4, 8, 0, 1),
               cell_format(bg=BODY, fg=GRAPHITE, bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 4, 8, 1, 2),
               cell_format(bg=BODY, fg=ORANGE, bold=True, fontSize=16,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 4, 8, 2, 5),
               cell_format(bg=BODY, fg="#6B6259", fontSize=10, wrapStrategy="WRAP", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"),
        repeat(grid(summary_id, 4, 8, 1, 2), {"numberFormat": {"type": "NUMBER", "pattern": "#,##0"}},
               "userEnteredFormat.numberFormat"),
        {"mergeCells": {"range": grid(summary_id, 10, 11, 0, 5), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 10, 11, 0, 5),
               cell_format(bg=ORANGE, fg="#FFFFFF", bold=True, fontSize=10,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 11, 12, 0, 5),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        repeat(grid(summary_id, 12, 17, 0, 5),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 12, 17, 1, 2),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=11, bold=True,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 12, 17, 2, 5),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=11, bold=True,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 12, 17, 0, 5), {"numberFormat": {"type": "NUMBER", "pattern": "#,##0"}},
               "userEnteredFormat.numberFormat"),
        {"mergeCells": {"range": grid(summary_id, 18, 19, 0, 5), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 18, 19, 0, 5),
               cell_format(bg=CREAM, fg="#6B6259", fontSize=9, wrapStrategy="WRAP", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"),
    ]
    for idx, width in ((0, 240), (1, 150), (2, 170), (3, 165), (4, 140)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 44), (1, 34), (3, 30), (4, 40), (5, 40), (6, 40), (7, 40),
                        (10, 30), (11, 34), (18, 34)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # --- References sheet -------------------------------------------------
    fmt += [
        repeat(grid(refs_id, 0, 1, 0, 4),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(refs_id, 1, 20, 0, 4),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
    ]
    for idx, width in ((0, 230), (1, 210), (2, 190), (3, 200)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": refs_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})

    # --- Instruction sheet ------------------------------------------------
    fmt += [
        {"mergeCells": {"range": grid(help_id, 0, 1, 0, 3), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(help_id, 1, 2, 0, 3), "mergeType": "MERGE_ALL"}},
        repeat(grid(help_id, 0, 1, 0, 3),
               cell_format(bg=GRAPHITE, fg="#FFFFFF", bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 1, 2, 0, 3),
               cell_format(bg=CREAM, fg="#3A3530", fontSize=10, wrapStrategy="WRAP", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"),
        repeat(grid(help_id, 2, 11, 0, 1),
               cell_format(bg=BODY, fg=ORANGE, bold=True, fontSize=11,
                           horizontalAlignment="CENTER", verticalAlignment="TOP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(help_id, 2, 11, 1, 3),
               cell_format(bg=BODY, fg=GRAPHITE, fontSize=10, wrapStrategy="WRAP", verticalAlignment="TOP"),
               "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"),
        {"mergeCells": {"range": grid(help_id, 12, 13, 0, 3), "mergeType": "MERGE_ALL"}},
        repeat(grid(help_id, 12, 13, 0, 3),
               cell_format(bg=ORANGE, fg="#FFFFFF", bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
    ]
    legend = [(13, *CF_RED), (14, *CF_AMBER), (15, *CF_GREEN), (16, *CF_MISSING)]
    for row, bg, fg in legend:
        fmt.append(repeat(grid(help_id, row, row + 1, 0, 1),
                          cell_format(bg=bg, fg=fg, bold=True, fontSize=10,
                                      horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                          "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
        fmt.append(repeat(grid(help_id, row, row + 1, 1, 3),
                          cell_format(bg=BODY, fg="#3A3530", fontSize=10, wrapStrategy="WRAP",
                                      verticalAlignment="MIDDLE"),
                          "userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)"))
        fmt.append({"mergeCells": {"range": grid(help_id, row, row + 1, 1, 3), "mergeType": "MERGE_ALL"}})
    for idx, width in ((0, 150), (1, 520), (2, 180)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 44), (1, 40)):
        fmt.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    apply_layout(api, spreadsheet_id, fmt)
    print(f"T3 built: https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", required=True)
    parser.add_argument("--spreadsheet", required=True)
    args = parser.parse_args()
    build(args.credentials, args.spreadsheet)


if __name__ == "__main__":
    main()
