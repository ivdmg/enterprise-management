"""Read-only synthetic workbook adapters for the local customer preview."""

from datetime import date, datetime, timedelta
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook


PAYMENT_COLUMNS = ("ID", "Дата", "Направление", "Статья", "Контрагент", "Договор", "Сумма, ₽",
                   "Статус", "Счёт/касса", "Способ", "Срок оплаты", "Дата факта", "Комментарий")
TASK_COLUMNS = ("ID", "Поручение", "Объект/точка", "Договор", "Ответственный", "Роль", "Поставлено",
                "Срок", "Приоритет", "Статус", "Дата закрытия", "Результат", "Риск, ₽")
ROLES = {"Руководитель": "ceo", "Менеджер": "manager", "Юрист": "lawyer", "Инженер": "engineer",
         "Снабженец": "procurement", "Бухгалтер": "accountant"}
PRIORITIES = {"Высокий": "high", "Средний": "medium", "Низкий": "low"}
STATUSES = {"Просрочено": "overdue", "Закрыто": "approved_closed", "В работе": "in_progress", "Открыто": "pending"}


def _records(content: bytes, sheet: str, columns: tuple[str, ...], prefix: str):
    workbook = load_workbook(BytesIO(content), data_only=True, read_only=True)
    records = []
    identifiers = set()
    try:
        for index, row in enumerate(workbook[sheet].iter_rows(max_col=len(columns), values_only=True), 1):
            if index < 4:
                continue
            if index == 4:
                if row != columns:
                    raise ValueError(f"Unexpected columns in {sheet}")
                continue
            identifier = row[0]
            if not isinstance(identifier, str) or not identifier.startswith(prefix):
                continue
            if identifier in identifiers:
                raise ValueError(f"Duplicate row identifier in {sheet}")
            identifiers.add(identifier)
            records.append(dict(zip(columns, row, strict=True)))
    finally:
        workbook.close()
    return records


def _day(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str) and value.strip():
        day = value.strip()
        for pattern in ("%Y-%m-%d", "%d.%m.%Y"):
            try:
                return datetime.strptime(day, pattern).date()
            except ValueError:
                continue
    return None


def read_payments(content: bytes):
    payments = []
    for row in _records(content, "Платежи", PAYMENT_COLUMNS, "PAY-"):
        amount = row["Сумма, ₽"]
        direction = row["Направление"]
        status = row["Статус"]
        if amount is None or direction not in ("Приход", "Расход") or status not in ("Факт", "План"):
            continue
        payments.append({
            "id": row["ID"],
            "date": _day(row["Дата"]),
            "direction": direction,
            "category": row["Статья"],
            "counterparty": row["Контрагент"],
            "amount": Decimal(str(amount)),
            "status": status,
            "due": _day(row["Срок оплаты"]),
            "fact": _day(row["Дата факта"]),
        })
    return payments


def finance_preview(payments, today: date, period: str, source_url: str):
    if period == "quarter":
        start = today - timedelta(days=90)
    elif period == "year":
        start = today.replace(month=1, day=1)
    else:
        start = today.replace(day=1)

    dynamics = {}
    debtors = {}
    creditors = {}
    calendar = []
    for payment in payments:
        incoming = payment["direction"] == "Приход"
        amount = payment["amount"]
        counterparty = payment["counterparty"]
        if payment["status"] == "Факт":
            fact = payment["fact"] or payment["date"]
            if fact and start <= fact <= today:
                values = dynamics.setdefault(fact.isoformat(), {"incoming": Decimal(0), "outgoing": Decimal(0)})
                values["incoming" if incoming else "outgoing"] += amount
        if payment["status"] == "План" and counterparty:
            target = debtors if incoming else creditors
            target[counterparty] = (*target.get(counterparty, ()), payment)
        deadline = payment["due"] or payment["date"]
        if deadline:
            calendar.append({
                "id": payment["id"], "date": deadline.isoformat(),
                "title": f'{payment["direction"]} · {payment["category"]}' if payment["category"] else payment["direction"],
                "counterparty": counterparty, "status": payment["status"], "amount": float(amount),
            })

    def top(rows):
        entries = []
        for counterparty, obligations in rows.items():
            dates = [entry["due"] for entry in obligations if entry["due"]]
            deadline = min(dates) if dates else None
            entries.append({
                "counterparty": counterparty,
                "debt_sum": float(sum(entry["amount"] for entry in obligations)),
                **({"payment_due_date": deadline.isoformat(), "overdue_days": max(0, (today - deadline).days)} if deadline else {}),
            })
        return sorted(entries, key=lambda row: row["debt_sum"], reverse=True)[:5]

    incoming = sum(entry["incoming"] for entry in dynamics.values())
    outgoing = sum(entry["outgoing"] for entry in dynamics.values())
    return {
        "synthetic": True,
        "synthetic_source_url": source_url,
        "synthetic_payments": calendar,
        "total_incoming": float(incoming),
        "total_outgoing": float(outgoing),
        "net_cash_flow": float(incoming - outgoing),
        "dynamics": [{"date": key, **{name: float(value) for name, value in dynamics[key].items()}} for key in sorted(dynamics)],
        "top_debtors": top(debtors),
        "top_creditors": top(creditors),
    }


def task_preview(content: bytes, today: date, source_url: str):
    tasks = []
    for row in _records(content, "Поручения", TASK_COLUMNS, "T4-"):
        deadline = _day(row["Срок"])
        status = STATUSES.get(row["Статус"])
        priority = PRIORITIES.get(row["Приоритет"])
        if not (deadline and status and priority and row["Поручение"] and row["Ответственный"]):
            continue
        days_remaining = (deadline - today).days
        creation = _day(row["Поставлено"])
        risk = row["Риск, ₽"]
        tasks.append({
            "id": row["ID"], "synthetic": True,
            "task_title": row["Поручение"],
            "description": " · ".join(str(value) for value in (row["Объект/точка"], row["Результат"]) if value),
            "related_contract": row["Договор"],
            "responsible_role": ROLES.get(row["Роль"], ""),
            "responsible_person": row["Ответственный"],
            "due_date": deadline.isoformat(),
            "days_remaining": days_remaining,
            "is_urgent": status != "approved_closed" and days_remaining <= 5,
            "source": "drive_sync",
            "source_label": "Синтетические данные",
            "status": "overdue" if status != "approved_closed" and days_remaining < 0 else status,
            "priority": priority,
            "google_drive_link": source_url,
            **({"created_at": creation.isoformat()} if creation else {}),
            **({"estimated_penalty_amount": float(risk)} if risk is not None else {}),
        })
    return tasks


def finance_is_empty(data):
    return isinstance(data, dict) and all(data.get(field) == [] for field in ("dynamics", "top_debtors", "top_creditors"))
