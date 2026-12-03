"""Sheet parser tests exercise validation without contacting Google or a database."""
from datetime import date

import pytest

from app.services.task_sheets import TASK_HEADER, _google_date, parse_tasks


def test_import_parses_formulas_as_values_and_leaves_exported_rows_alone():
    app_id = "APP-00000000-0000-0000-0000-000000000001"
    rows, identifiers, rejected = parse_tasks([
        list(TASK_HEADER),
        ["t-0001", "emp-017", " Согласовать договор ", "2026-12-10", "Прочитать приложение", "В работе"],
        [app_id, "EMP-017", "Экспортированное поручение", "2026-12-14"],
        ["t-0002", "emp-018", "Встреча", 46366],
    ])

    assert rejected == 0
    assert {row.code for row in rows} == {"T-0001", "T-0002"}
    assert app_id.upper() in identifiers
    assert rows[0].staff_code == "EMP-017"
    assert rows[0].title == "Согласовать договор"
    assert rows[0].due == date(2026, 12, 10)
    assert rows[0].status == "in_progress"
    assert rows[1].due == date(2026, 12, 10)
    assert rows[1].status == "in_progress"


def test_invalid_duplicate_and_unknown_states_are_not_imported():
    app_id = "APP-00000000-0000-0000-0000-000000000001"
    rows, identifiers, rejected = parse_tasks([
        list(TASK_HEADER),
        ["T-01", "EMP-001", "Раз", "10.12.2026"],
        ["t-01", "EMP-007", "Два", "10.12.2026"],
        ["T-02", "", "Отсутствует ID исполнителя", "10.12.2026"],
        ["T-03", "EMP-007", "Нет даты", 1.5],
        ["T-04", "EMP-007", "Неверный статус", "10.12.2026", "", "В архиве"],
        [app_id],
        [app_id.lower()],
        [],
    ])

    assert rows == []
    assert rejected == 7
    assert app_id.upper() in identifiers  # A second append cannot create another copy.


def test_schema_drift_and_invalid_serial_stop_import():
    with pytest.raises(ValueError, match="header"):
        parse_tasks([["ID менялся"]])
    for serial in (True, 1.5, 0, 10**10):
        with pytest.raises(ValueError):
            _google_date(serial)
