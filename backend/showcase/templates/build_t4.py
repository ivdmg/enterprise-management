"""Build the T4 «Поручения и сроки» Google Sheet.

Usage:
  python build_t4.py \
    --credentials "/path/to/credentials.json" \
    --spreadsheet "1DrHAYke6gwQoa-68hcfk6PUENyAGyvbqYow8oY7PH-U"

The service account must have Editor access. The script renames the spreadsheet,
renames the first tab to «Поручения», adds «Сводка», «Справочники» and
«Инструкция», writes 30 task rows linked to contracts DOG-2026-001..012 and
applies the T1 visual language. Re-running rewrites the data area and replaces
conditional-format rules, so the result is stable.
"""

from __future__ import annotations

import argparse

from sheets_helpers import Sheets, apply_layout, cell_format, grid, repeat, rgb

TITLE = "ПОРУЧЕНИЯ И СРОКИ"
SUBTITLE = ("Одна строка = одно поручение. ID не меняйте. Даты — ДД.ММ.ГГГГ. "
            "Роль, приоритет и статус выбирайте из списка. Просроченные строки подсвечены красным.")

# Group headers. Column A is frozen, so the first group's merge starts at B and
# A carries its own group label.
GROUPS = [
    ("Что", 0, 4),
    ("Кто", 4, 6),
    ("Когда", 6, 9),
    ("Итог", 9, 13),
]

HEADERS = [
    "ID", "Поручение", "Объект/точка", "Договор", "Ответственный", "Роль",
    "Поставлено", "Срок", "Приоритет", "Статус", "Дата закрытия", "Результат", "Риск, ₽",
]

ROLES = ["Руководитель", "Менеджер", "Юрист", "Снабженец", "Бухгалтер", "Инженер"]
PRIORITIES = ["Высокий", "Средний", "Низкий"]
STATUSES = ["Открыто", "В работе", "Просрочено", "Закрыто"]

# (id, task, object, contract, owner, role, assigned, due, priority, status,
#  closed, result, risk)
DATA = [
    ("T4-001", "Согласовать новый график модернизации зоны приёмки", "Зона приёмки",
     "DOG-2026-001", "Алина Ветрова", "Руководитель", "2026-11-10", "2026-12-05",
     "Высокий", "В работе", "", "Ждём ответа подрядчика", 480000),
    ("T4-002", "Подготовить доп. соглашение по срокам модернизации", "Зона приёмки",
     "DOG-2026-001", "Кира Ясенева", "Юрист", "2026-11-12", "2026-11-28",
     "Высокий", "Просрочено", "", "Проект не согласован", 320000),
    ("T4-003", "Принять акт монтажа системы контроля доступа", "Зона приёмки",
     "DOG-2026-004", "Роман Камышев", "Инженер", "2026-11-20", "2026-12-10",
     "Средний", "В работе", "", "Идёт проверка шлейфов", 150000),
    ("T4-004", "Проверить комплектность кабельной поставки", "Склад",
     "DOG-2026-008", "Никита Лиственный", "Снабженец", "2026-11-18", "2026-12-04",
     "Средний", "Открыто", "", "", 90000),
    ("T4-005", "Закрыть акт поверки узла учёта", "Насосная станция",
     "DOG-2026-005", "Дина Рябинова", "Бухгалтер", "2026-10-28", "2026-11-25",
     "Высокий", "Просрочено", "", "Нет подписанного акта", 210000),
    ("T4-006", "Согласовать график пусконаладки резервного щита", "Резервный щит",
     "DOG-2026-011", "Лев Вишневский", "Инженер", "2026-11-25", "2026-12-15",
     "Средний", "В работе", "", "", 260000),
    ("T4-007", "Получить счёт на продление лицензии", "Склад",
     "DOG-2026-012", "Мирон Соснов", "Менеджер", "2026-11-15", "2026-11-27",
     "Высокий", "Просрочено", "", "Счёт не выставлен", 120000),
    ("T4-008", "Согласовать спецификацию резервного щита", "Резервный щит",
     "DOG-2026-011", "Алина Ветрова", "Руководитель", "2026-11-20", "2026-12-03",
     "Высокий", "Открыто", "", "", 400000),
    ("T4-009", "Проверить готовность сервисной площадки", "Сервисная площадка",
     "DOG-2026-002", "Мирон Соснов", "Менеджер", "2026-11-22", "2026-12-06",
     "Средний", "В работе", "", "Замечание по освещению", 95000),
    ("T4-010", "Обновить план работ по автоматике конвейера", "Конвейер",
     "DOG-2026-007", "Зоя Ольхина", "Инженер", "2026-11-05", "2026-12-09",
     "Средний", "В работе", "", "", 140000),
    ("T4-011", "Собрать документы по вентиляции в архив", "Вентиляция",
     "DOG-2026-006", "Лев Вишневский", "Инженер", "2026-09-29", "2026-10-10",
     "Низкий", "Закрыто", "2026-10-08", "Акт и исполнительная схема в архиве", 0),
    ("T4-012", "Сверить суммы в акте диагностики насосной станции", "Насосная станция",
     "DOG-2026-009", "Мария Туманова", "Бухгалтер", "2026-11-09", "2026-11-20",
     "Низкий", "Закрыто", "2026-11-18", "Расхождений нет", 0),
    ("T4-013", "Закрыть накладные по обновлению склада", "Склад",
     "DOG-2026-010", "Илья Берестов", "Снабженец", "2026-08-31", "2026-09-10",
     "Низкий", "Закрыто", "2026-09-09", "Накладные закрыты", 0),
    ("T4-014", "Принять насосное оборудование на площадке", "Насосная станция",
     "DOG-2026-003", "Кира Ясенева", "Менеджер", "2026-10-01", "2026-10-12",
     "Средний", "Закрыто", "2026-10-10", "Акт подписан без замечаний", 0),
    ("T4-015", "Проверить уставку автоматики конвейера", "Конвейер",
     "DOG-2026-007", "Роман Камышев", "Инженер", "2026-11-26", "2026-12-07",
     "Высокий", "Открыто", "", "", 180000),
    ("T4-016", "Запросить акт по договору поверки приборов", "Насосная станция",
     "DOG-2026-005", "Кира Ясенева", "Юрист", "2026-11-26", "2026-12-02",
     "Высокий", "Открыто", "", "", 210000),
    ("T4-017", "Подготовить претензию по срокам поставки кабеля", "Склад",
     "DOG-2026-008", "Кира Ясенева", "Юрист", "2026-11-29", "2026-12-08",
     "Средний", "Открыто", "", "", 160000),
    ("T4-018", "Проверить смету модернизации зоны приёмки", "Зона приёмки",
     "DOG-2026-001", "Дина Рябинова", "Бухгалтер", "2026-11-27", "2026-12-11",
     "Средний", "В работе", "", "Сверяем с КС-2", 220000),
    ("T4-019", "Согласовать замену кабеля на складе", "Склад",
     "DOG-2026-008", "Никита Лиственный", "Снабженец", "2026-11-21", "2026-11-30",
     "Средний", "Просрочено", "", "Ждём решение по аналогу", 75000),
    ("T4-020", "Оформить допуск подрядчика на площадку", "Сервисная площадка",
     "DOG-2026-002", "Илья Берестов", "Менеджер", "2026-11-24", "2026-12-04",
     "Низкий", "В работе", "", "", 40000),
    ("T4-021", "Проверить шкаф автоматики после монтажа", "Конвейер",
     "DOG-2026-007", "Зоя Ольхина", "Инженер", "2026-11-28", "2026-12-14",
     "Средний", "Открыто", "", "", 130000),
    ("T4-022", "Сверить лицензии на ПО с условиями договора", "Склад",
     "DOG-2026-012", "Мария Туманова", "Юрист", "2026-11-19", "2026-12-01",
     "Высокий", "Просрочено", "", "Срок лицензии истекает", 90000),
    ("T4-023", "Закрыть авансовый отчёт по вентиляции", "Вентиляция",
     "DOG-2026-006", "Дина Рябинова", "Бухгалтер", "2026-10-02", "2026-10-15",
     "Низкий", "Закрыто", "2026-10-14", "Отчёт принят", 0),
    ("T4-024", "Согласовать объём работ по резервному щиту", "Резервный щит",
     "DOG-2026-011", "Роман Камышев", "Руководитель", "2026-11-30", "2026-12-16",
     "Высокий", "Открыто", "", "", 350000),
    ("T4-025", "Проверить крепление насосных агрегатов", "Насосная станция",
     "DOG-2026-003", "Илья Берестов", "Инженер", "2026-10-05", "2026-10-16",
     "Средний", "Закрыто", "2026-10-15", "Замечаний нет", 0),
    ("T4-026", "Подготовить акт приёмки сервисной площадки", "Сервисная площадка",
     "DOG-2026-002", "Мария Туманова", "Менеджер", "2026-11-30", "2026-12-12",
     "Средний", "Открыто", "", "", 110000),
    ("T4-027", "Согласовать график поставки кабельной продукции", "Склад",
     "DOG-2026-008", "", "", "2026-12-01", "2026-12-18",
     "Низкий", "Открыто", "", "", 60000),
    ("T4-028", "Проверить исполнительную документацию по СКУД", "Зона приёмки",
     "DOG-2026-004", "Кира Ясенева", "Юрист", "2026-11-23", "2026-12-05",
     "Средний", "В работе", "", "", 145000),
    ("T4-029", "Оценить остаток по смете вентиляции", "Вентиляция",
     "DOG-2026-006", "Дина Рябинова", "Бухгалтер", "2026-11-27", "2026-12-09",
     "Низкий", "В работе", "", "", 25000),
    ("T4-030", "Сверить сроки лицензии с ИТ-планом", "Склад",
     "DOG-2026-012", "", "", "2026-11-26", "2026-12-03",
     "Средний", "Открыто", "", "", 45000),
]

COL = {name: i for i, name in enumerate(HEADERS)}
SHEET_ROWS = 100
SHEET_COLS = len(HEADERS)
DATA_START = 5  # 1-based first data row
FIRST_DATA_IDX = DATA_START - 1  # 0-based


def drop_stale_merges(api: Sheets, spreadsheet_id: str, requests_: list[dict]) -> None:
    """Remove merges that are no longer part of the layout (keeps re-runs clean)."""
    wanted: dict[int, set[tuple[int, int, int, int]]] = {}
    for request in requests_:
        if "mergeCells" not in request:
            continue
        r = request["mergeCells"]["range"]
        wanted.setdefault(r["sheetId"], set()).add(
            (r["startRowIndex"], r["endRowIndex"], r["startColumnIndex"], r["endColumnIndex"]))
    drops = []
    for sheet in api.layout(spreadsheet_id):
        sid = sheet["properties"]["sheetId"]
        keep = wanted.get(sid, set())
        for m in sheet.get("merges", []):
            key = (m["startRowIndex"], m["endRowIndex"], m["startColumnIndex"], m["endColumnIndex"])
            if key not in keep:
                drops.append({"unmergeCells": {"range": {**m, "sheetId": sid}}})
    api.batch(spreadsheet_id, drops)


def build(credentials_path: str, spreadsheet_id: str) -> None:
    api = Sheets(credentials_path)
    meta = api.get(spreadsheet_id)
    first = meta["sheets"][0]["properties"]

    api.rename_spreadsheet(spreadsheet_id, "04. Поручения и сроки")

    requests_: list[dict] = [{
        "updateSheetProperties": {
            "properties": {
                "sheetId": first["sheetId"], "title": "Поручения",
                "gridProperties": {"rowCount": SHEET_ROWS, "columnCount": SHEET_COLS,
                                   "frozenRowCount": 4, "frozenColumnCount": 1},
            },
            "fields": "title,gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)",
        },
    }]
    existing = {sheet["properties"]["title"] for sheet in meta["sheets"]}
    for title, index, rows, cols in (("Сводка", 1, 60, 6), ("Справочники", 2, 40, 4),
                                     ("Инструкция", 3, 40, 4)):
        if title in existing:
            continue
        requests_.append({"addSheet": {"properties": {
            "title": title, "index": index,
            "gridProperties": {"rowCount": rows, "columnCount": cols},
        }}})
    api.batch(spreadsheet_id, requests_)

    meta = api.get(spreadsheet_id)
    ids = {sheet["properties"]["title"]: sheet["properties"]["sheetId"] for sheet in meta["sheets"]}
    data_id = ids["Поручения"]
    summary_id = ids["Сводка"]
    refs_id = ids["Справочники"]
    help_id = ids["Инструкция"]

    # --- Values -------------------------------------------------------------
    values: list[list] = [
        ["T4", TITLE, *([""] * (SHEET_COLS - 2))],
        ["", SUBTITLE, *([""] * (SHEET_COLS - 2))],
        ["Что", "", "", "", "Кто", "", "Когда", "", "", "Итог", "", "", ""],
        HEADERS,
    ]
    for row in DATA:
        rec: list = [""] * SHEET_COLS
        for key, value in zip(HEADERS, row):
            rec[COL[key]] = value if value is not None else ""
        values.append(rec)

    blank_rows = [[""] * SHEET_COLS for _ in range(SHEET_ROWS)]

    summary_values = [
        ["СВОДКА ПО ПОРУЧЕНИЯМ", "", "", ""],
        ["", "", "", ""],
        ["Показатель", "Значение", "Что значит", ""],
        ["Всего поручений", "=COUNTA(Поручения!A5:A)", "Все записи реестра", ""],
        ["Открыто", '=COUNTA(Поручения!A5:A)-COUNTIF(Поручения!J5:J;"Закрыто")',
         "Не закрытые поручения", ""],
        ["Просрочено", '=COUNTIF(Поручения!J5:J;"Просрочено")', "Срок прошёл, работа не закрыта", ""],
        ["На этой неделе", '=COUNTIFS(Поручения!H5:H;">="&TODAY();Поручения!H5:H;"<="&TODAY()+7;'
                           'Поручения!J5:J;"<>Закрыто")', "Срок в ближайшие 7 дней", ""],
        ["Без ответственного", '=SUMPRODUCT((Поручения!A5:A<>"")*(Поручения!E5:E=""))',
         "Не назначен owner", ""],
        ["Сумма риска, ₽", "=SUM(Поручения!M5:M)", "Оценка последствий срыва", ""],
        ["", "", "", ""],
        ["Статус", "Количество", "Риск, ₽", ""],
        ["Открыто", '=COUNTIF(Поручения!J5:J;"Открыто")',
         '=SUMIFS(Поручения!M5:M;Поручения!J5:J;"Открыто")', ""],
        ["В работе", '=COUNTIF(Поручения!J5:J;"В работе")',
         '=SUMIFS(Поручения!M5:M;Поручения!J5:J;"В работе")', ""],
        ["Просрочено", '=COUNTIF(Поручения!J5:J;"Просрочено")',
         '=SUMIFS(Поручения!M5:M;Поручения!J5:J;"Просрочено")', ""],
        ["Закрыто", '=COUNTIF(Поручения!J5:J;"Закрыто")',
         '=SUMIFS(Поручения!M5:M;Поручения!J5:J;"Закрыто")', ""],
        ["", "", "", ""],
        ["Приоритет", "Количество", "Риск, ₽", ""],
        ["Высокий", '=COUNTIF(Поручения!I5:I;"Высокий")',
         '=SUMIFS(Поручения!M5:M;Поручения!I5:I;"Высокий")', ""],
        ["Средний", '=COUNTIF(Поручения!I5:I;"Средний")',
         '=SUMIFS(Поручения!M5:M;Поручения!I5:I;"Средний")', ""],
        ["Низкий", '=COUNTIF(Поручения!I5:I;"Низкий")',
         '=SUMIFS(Поручения!M5:M;Поручения!I5:I;"Низкий")', ""],
    ]

    refs_values = [
        ["Роль", "Приоритет", "Статус"],
        ["Руководитель", "Высокий", "Открыто"],
        ["Менеджер", "Средний", "В работе"],
        ["Юрист", "Низкий", "Просрочено"],
        ["Снабженец", "", "Закрыто"],
        ["Бухгалтер", "", ""],
        ["Инженер", "", ""],
    ]

    help_values = [
        ["КАК РАБОТАТЬ С ЛИСТОМ «ПОРУЧЕНИЯ»", "", "", ""],
        ["", "", "", ""],
        ["1", "Одна строка = одно поручение. Не объединяйте ячейки в данных и не вставляйте итоги внутрь таблицы.", "", ""],
        ["2", "ID не меняйте: по нему поручение связывается с договором, платежом и документом.", "", ""],
        ["3", "«Поставлено», «Срок» и «Дата закрытия» — даты в формате ДД.ММ.ГГГГ.", "", ""],
        ["4", "«Ответственный» — сотрудник из списка. «Роль» выбирайте из выпадающего списка.", "", ""],
        ["5", "«Приоритет»: Высокий — срыв останавливает договор, Средний — влияет на срок, Низкий — плановое.", "", ""],
        ["6", "«Статус»: Открыто → В работе → Закрыто. «Просрочено» ставьте, когда срок прошёл, а работа не закрыта.", "", ""],
        ["7", "«Дата закрытия» и «Результат» заполняются только для статуса «Закрыто».", "", ""],
        ["8", "«Риск, ₽» — оценка последствий срыва: штраф, простой, закупка взамен.", "", ""],
        ["9", "Красная заливка — просрочено, зелёная — закрыто, янтарная — высокий приоритет или срок на этой неделе.", "", ""],
        ["10", "Новые строки добавляйте ниже последней. «Сводка» пересчитывается автоматически.", "", ""],
        ["", "", "", ""],
        ["СТАТУСЫ", "", "", ""],
        ["Открыто", "Поручение выдано, работа ещё не начата.", "", ""],
        ["В работе", "Исполнитель приступил, срок не нарушен.", "", ""],
        ["Просрочено", "Срок прошёл, поручение не закрыто — нужен разбор на планёрке.", "", ""],
        ["Закрыто", "Результат получен, дата закрытия заполнена.", "", ""],
    ]

    api.values(spreadsheet_id, [
        {"range": f"Поручения!A1:M{SHEET_ROWS}", "values": blank_rows},
        {"range": f"Поручения!A1:M{len(values)}", "values": values},
        {"range": "Сводка!A1:D21", "values": summary_values},
        {"range": "Справочники!A1:C7", "values": refs_values},
        {"range": "Инструкция!A1:D18", "values": help_values},
    ])

    # --- Formatting ---------------------------------------------------------
    req: list[dict] = []
    body = f"userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"

    # Title and subtitle start at B (column A stays its own frozen cell).
    req += [
        {"mergeCells": {"range": grid(data_id, 0, 1, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        {"mergeCells": {"range": grid(data_id, 1, 2, 1, SHEET_COLS), "mergeType": "MERGE_ALL"}},
        repeat(grid(data_id, 0, 1, 1, SHEET_COLS),
               cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14,
                           verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 1, SHEET_COLS),
               cell_format(bg="#F3E7DC", fg="#3A3530", fontSize=10,
                           verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 0, 1, 0, 1),
               cell_format(bg="#1F1E1C", fg="#E4592B", bold=True, fontSize=14,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(data_id, 1, 2, 0, 1), cell_format(bg="#F3E7DC", fg="#3A3530"),
               "userEnteredFormat(backgroundColor,textFormat)"),
    ]

    # Group band: label in A for the first group, then merged bands from B.
    req.append(repeat(grid(data_id, 2, 3, 0, 1),
                      cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                                  horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                      "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
    for title, start, end in GROUPS:
        merge_start = max(start, 1)
        if merge_start >= end:
            req.append({"mergeCells": {"range": grid(data_id, 2, 3, start, end),
                                   "mergeType": "MERGE_ALL"}})
            req.append(repeat(grid(data_id, 2, 3, start, end),
                              cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                                          horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                              "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))
            continue
        req.append({"mergeCells": {"range": grid(data_id, 2, 3, merge_start, end),
                                   "mergeType": "MERGE_ALL"}})
        req.append(repeat(grid(data_id, 2, 3, merge_start, end),
                          cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                                      horizontalAlignment="CENTER", verticalAlignment="MIDDLE"),
                          "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"))

    req += [
        repeat(grid(data_id, 3, 4),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=9,
                           horizontalAlignment="CENTER", verticalAlignment="MIDDLE", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)"),
        repeat(grid(data_id, 4, SHEET_ROWS),
               cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=9,
                           verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        {"updateBorders": {"range": grid(data_id, 3, SHEET_ROWS),
                           "bottom": {"style": "SOLID", "color": rgb("#D9D2C7")}}},
    ]

    # Alternating light rows.
    for offset in range(len(DATA)):
        row0 = FIRST_DATA_IDX + offset
        if offset % 2 == 1:
            req.append(repeat(grid(data_id, row0, row0 + 1),
                              cell_format(bg="#FAF7F3", fg="#1F1E1C", fontSize=9,
                                          verticalAlignment="TOP", wrapStrategy="WRAP"),
                              "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"))

    # Number formats.
    for name in ("Поставлено", "Срок", "Дата закрытия"):
        idx = COL[name]
        req.append(repeat(grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
                          {"numberFormat": {"type": "DATE", "pattern": "DD.MM.YYYY"}},
                          "userEnteredFormat.numberFormat"))
    req.append(repeat(grid(data_id, 4, SHEET_ROWS, COL["Риск, ₽"], COL["Риск, ₽"] + 1),
                      {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
                      "userEnteredFormat.numberFormat"))
    req.append(repeat(grid(data_id, 4, SHEET_ROWS, COL["ID"], COL["ID"] + 1),
                      cell_format(bold=True, fg="#3A3530"),
                      "userEnteredFormat.textFormat(bold,foregroundColor)"))

    # Column widths.
    widths = {
        "ID": 90, "Поручение": 330, "Объект/точка": 150, "Договор": 130,
        "Ответственный": 150, "Роль": 115, "Поставлено": 100, "Срок": 100,
        "Приоритет": 100, "Статус": 110, "Дата закрытия": 105, "Результат": 210,
        "Риск, ₽": 110,
    }
    for name, width in widths.items():
        idx = COL[name]
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    for row, height in ((0, 42), (1, 30), (2, 26), (3, 40)):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})
    for offset in range(len(DATA)):
        row0 = FIRST_DATA_IDX + offset
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": data_id, "dimension": "ROWS", "startIndex": row0, "endIndex": row0 + 1},
            "properties": {"pixelSize": 36}, "fields": "pixelSize",
        }})

    # Data validation from the reference tab.
    for name, ref in (("Роль", "Справочники!$A$2:$A$7"),
                      ("Приоритет", "Справочники!$B$2:$B$4"),
                      ("Статус", "Справочники!$C$2:$C$4")):
        idx = COL[name]
        req.append({"setDataValidation": {
            "range": grid(data_id, 4, SHEET_ROWS, idx, idx + 1),
            "rule": {"condition": {"type": "ONE_OF_RANGE", "values": [{"userEnteredValue": "=" + ref}]},
                     "showCustomUi": True, "strict": True},
        }})

    # Conditional formatting: overdue red, closed green, high priority amber.
    cf = [
        (grid(data_id, 4, SHEET_ROWS, COL["Статус"], COL["Статус"] + 1),
         '=$J5="Просрочено"', "#F8D7DA", "#8A1C1C"),
        (grid(data_id, 4, SHEET_ROWS, COL["Статус"], COL["Статус"] + 1),
         '=$J5="Закрыто"', "#D9EAD3", "#274E13"),
        (grid(data_id, 4, SHEET_ROWS, COL["Приоритет"], COL["Приоритет"] + 1),
         '=AND($I5="Высокий";$J5<>"Закрыто")', "#FCE8C8", "#7A4A00"),
        (grid(data_id, 4, SHEET_ROWS, COL["Срок"], COL["Срок"] + 1),
         '=AND($H5<>"";$J5<>"Закрыто";$H5<TODAY())', "#F8D7DA", "#8A1C1C"),
        (grid(data_id, 4, SHEET_ROWS, COL["Срок"], COL["Срок"] + 1),
         '=AND($H5<>"";$J5<>"Закрыто";$H5>=TODAY();$H5<=TODAY()+7)', "#FCE8C8", "#7A4A00"),
    ]
    for range_, formula, bg, fg in cf:
        req.append({"addConditionalFormatRule": {"rule": {
            "ranges": [range_],
            "booleanRule": {"condition": {"type": "CUSTOM_FORMULA",
                                          "values": [{"userEnteredValue": formula}]},
                            "format": {"backgroundColor": rgb(bg),
                                       "textFormat": {"foregroundColor": rgb(fg)}}},
        }, "index": 0}})

    # --- Summary sheet ------------------------------------------------------
    req += [
        {"mergeCells": {"range": grid(summary_id, 0, 1, 0, 3), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 0, 1, 0, 3),
               cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        {"mergeCells": {"range": grid(summary_id, 1, 2, 0, 3), "mergeType": "MERGE_ALL"}},
        repeat(grid(summary_id, 1, 2, 0, 3), cell_format(bg="#F3E7DC", fg="#3A3530", fontSize=10),
               "userEnteredFormat(backgroundColor,textFormat)"),
        repeat(grid(summary_id, 2, 3, 0, 3),
               cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 3, 9, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                         verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 9, 10, 0, 3), cell_format(bg="#FFFFFF"),
               "userEnteredFormat(backgroundColor)"),
        repeat(grid(summary_id, 10, 11, 0, 3),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 11, 15, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                           verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(summary_id, 16, 17, 0, 3),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(summary_id, 17, 20, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                           verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        # Numbers: KPI column B.
        repeat(grid(summary_id, 3, 9, 1, 2), {"numberFormat": {"type": "NUMBER", "pattern": "#,##0"}},
               "userEnteredFormat.numberFormat"),
        repeat(grid(summary_id, 8, 9, 1, 2), {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
               "userEnteredFormat.numberFormat"),
    ]
    for row in range(11, 15):
        req.append(repeat(grid(summary_id, row, row + 1, 2, 3),
                          {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
                          "userEnteredFormat.numberFormat"))
    for row in range(17, 20):
        req.append(repeat(grid(summary_id, row, row + 1, 2, 3),
                          {"numberFormat": {"type": "CURRENCY", "pattern": "#,##0 ₽"}},
                          "userEnteredFormat.numberFormat"))
    # Strong emphasis on the risk total.
    req.append(repeat(grid(summary_id, 8, 9, 0, 1), cell_format(bold=True, fg="#8A1C1C"),
                      "userEnteredFormat.textFormat(bold,foregroundColor)"))
    for idx, width in ((0, 240), (1, 130), (2, 250)):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    # Hide spare columns so the printed/visible table ends at column C.
    req.append({"updateDimensionProperties": {
        "range": {"sheetId": summary_id, "dimension": "COLUMNS", "startIndex": 3, "endIndex": 6},
        "properties": {"hiddenByUser": True}, "fields": "hiddenByUser",
    }})
    for row, height in ((0, 42), (2, 28), (10, 28), (16, 28)):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": summary_id, "dimension": "ROWS", "startIndex": row, "endIndex": row + 1},
            "properties": {"pixelSize": height}, "fields": "pixelSize",
        }})

    # --- Reference sheet ----------------------------------------------------
    req += [
        repeat(grid(refs_id, 0, 1, 0, 3),
               cell_format(bg="#2B2A27", fg="#FFFFFF", bold=True, fontSize=10,
                           horizontalAlignment="LEFT", verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"),
        repeat(grid(refs_id, 1, 7, 0, 3), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                      verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
    ]
    for idx, width in ((0, 180), (1, 150), (2, 150)):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": refs_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    req.append({"updateDimensionProperties": {
        "range": {"sheetId": refs_id, "dimension": "COLUMNS", "startIndex": 3, "endIndex": 4},
        "properties": {"hiddenByUser": True}, "fields": "hiddenByUser",
    }})

    # --- Instruction sheet --------------------------------------------------
    req += [
        {"mergeCells": {"range": grid(help_id, 0, 1, 0, 3), "mergeType": "MERGE_ALL"}},
        repeat(grid(help_id, 0, 1, 0, 3),
               cell_format(bg="#1F1E1C", fg="#FFFFFF", bold=True, fontSize=14, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 2, 12, 0, 4), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                       verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
        repeat(grid(help_id, 13, 14, 0, 4),
               cell_format(bg="#E4592B", fg="#FFFFFF", bold=True, fontSize=10, verticalAlignment="MIDDLE"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)"),
        repeat(grid(help_id, 14, 18, 0, 4), cell_format(bg="#FFFFFF", fg="#1F1E1C", fontSize=10,
                                                        verticalAlignment="TOP", wrapStrategy="WRAP"),
               "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)"),
    ]
    for idx, width in ((0, 115), (1, 620), (2, 220)):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "COLUMNS", "startIndex": idx, "endIndex": idx + 1},
            "properties": {"pixelSize": width}, "fields": "pixelSize",
        }})
    req.append({"updateDimensionProperties": {
        "range": {"sheetId": help_id, "dimension": "COLUMNS", "startIndex": 3, "endIndex": 4},
        "properties": {"hiddenByUser": True}, "fields": "hiddenByUser",
    }})
    for row0 in range(2, 12):
        req.append({"updateDimensionProperties": {
            "range": {"sheetId": help_id, "dimension": "ROWS", "startIndex": row0, "endIndex": row0 + 1},
            "properties": {"pixelSize": 30}, "fields": "pixelSize",
        }})

    drop_stale_merges(api, spreadsheet_id, req)
    apply_layout(api, spreadsheet_id, req)
    print(f"T4 built: https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", required=True)
    parser.add_argument("--spreadsheet", required=True)
    args = parser.parse_args()
    build(args.credentials, args.spreadsheet)


if __name__ == "__main__":
    main()