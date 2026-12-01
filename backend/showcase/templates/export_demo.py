"""Export the four demo Google Sheets to the static demo JSON.

Usage:
  python export_demo.py --credentials /path/to/credentials.json

The script is read-only: it uses the Sheets API with UNFORMATTED_VALUE and
writes only frontend/src/monitor/sheetData.json.
"""

from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timedelta
from pathlib import Path

import requests
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials

SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
SHEETS = {
    "contracts": ("1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho", "Договоры!A5:T100"),
    "payments": ("1XsOS7iMXtmab6iktY1GdGiu0gLbLTGb1jYHi0lY0bHw", "Платежи!A5:M100"),
    "employees": ("1r5tzGfjcCSUuGJmzHOJihdX3Jq29WfBEjXrcvLWokUU", "Сотрудники!A5:Q100"),
    "tasks": ("1DrHAYke6gwQoa-68hcfk6PUENyAGyvbqYow8oY7PH-U", "Поручения!A5:M100"),
}
DOC_TYPES = ["Медосмотр", "Охрана труда", "Пожарная безопасность", "Проф. допуск", "Спецтехника"]
MONTHS = ["янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек."]


def to_iso(value) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return (date(1899, 12, 30) + timedelta(days=int(value))).isoformat()
    text = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d.%m.%y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f"bad date: {value!r}")


def to_num(value, default=0) -> float:
    if value is None or value == "":
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).replace("\xa0", "").replace(" ", "").replace("₽", "").replace(",", ".")
    try:
        return float(text)
    except ValueError:
        return default


def day_diff(a: str, b: str) -> int:
    return (date.fromisoformat(a) - date.fromisoformat(b)).days


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", required=True)
    args = parser.parse_args()

    creds = Credentials.from_service_account_file(args.credentials, scopes=SCOPES)
    creds.refresh(Request())
    session = requests.Session()
    session.headers["Authorization"] = f"Bearer {creds.token}"

    raw: dict[str, list[list]] = {}
    for key, (spreadsheet_id, range_) in SHEETS.items():
        response = session.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values/{range_}",
            params={"valueRenderOption": "UNFORMATTED_VALUE", "dateTimeRenderOption": "SERIAL_NUMBER"},
        )
        response.raise_for_status()
        raw[key] = [row for row in response.json().get("values", []) if any(v != "" for v in row)]

    today = date.today().isoformat()
    company = "ООО «Северный контур»"
    updated_at = datetime.now().astimezone().replace(microsecond=0).isoformat()

    contracts = []
    for row in raw["contracts"]:
        row += [""] * (20 - len(row))
        due = to_iso(row[8])
        fact = to_iso(row[9]) if row[9] not in ("", None) else None
        status = str(row[12]).strip()
        overdue = max(0, day_diff(today, due)) if due and status not in ("Закрыт", "Расторгнут") else 0
        penalty = to_num(row[17])
        contracts.append({
            "id": str(row[0]),
            "number": str(row[1]),
            "counterparty": str(row[2]),
            "role": str(row[3]),
            "subject": str(row[4]),
            "type": str(row[5]),
            "amount": to_num(row[6]),
            "startDate": to_iso(row[7]),
            "dueDate": due,
            "factDate": fact,
            "overdueDays": overdue,
            "stage": str(row[11]),
            "status": status,
            "owner": str(row[13]),
            "document": str(row[14]) if row[14] else "",
            "comment": str(row[15]) if row[15] else "",
            "penaltyPercent": to_num(row[16]),
            "penaltyAmount": round(penalty if penalty else (to_num(row[6]) * to_num(row[16]) / 100 * overdue)),
            "risk": str(row[18]),
            "nextAction": str(row[19]),
        })

    payments = []
    for row in raw["payments"]:
        row += [""] * (13 - len(row))
        payments.append({
            "id": str(row[0]),
            "date": to_iso(row[1]),
            "direction": str(row[2]),
            "category": str(row[3]),
            "counterparty": str(row[4]),
            "contractId": str(row[5]),
            "amount": to_num(row[6]),
            "status": str(row[7]),
            "account": str(row[8]),
            "method": str(row[9]),
            "dueDate": to_iso(row[10]) if row[10] not in ("", None) else None,
            "factDate": to_iso(row[11]) if row[11] not in ("", None) else None,
            "comment": str(row[12]) if row[12] else "",
        })

    employees = []
    for row in raw["employees"]:
        row += [""] * (17 - len(row))
        documents = []
        for index, doc_type in enumerate(DOC_TYPES):
            number = row[5 + index * 2]
            expiry = to_iso(row[6 + index * 2]) if row[6 + index * 2] not in ("", None) else None
            if not expiry:
                status = "missing"
            else:
                days = day_diff(expiry, today)
                status = "expired" if days < 0 else "expiring" if days <= 30 else "ok"
            documents.append({
                "type": doc_type,
                "number": str(number) if number else "",
                "expiresAt": expiry,
                "status": status,
            })
        employees.append({
            "id": f"EMP-{row[0]}",
            "name": str(row[1]),
            "department": str(row[2]),
            "position": str(row[3]),
            "hiredAt": to_iso(row[4]),
            "documents": documents,
            "owner": str(row[15]) if row[15] else "",
            "comment": str(row[16]) if row[16] else "",
        })

    tasks = []
    for row in raw["tasks"]:
        row += [""] * (13 - len(row))
        tasks.append({
            "id": str(row[0]),
            "title": str(row[1]),
            "object": str(row[2]),
            "contractId": str(row[3]),
            "owner": str(row[4]) if row[4] else "",
            "role": str(row[5]),
            "createdAt": to_iso(row[6]),
            "dueDate": to_iso(row[7]),
            "priority": str(row[8]),
            "status": str(row[9]),
            "closedAt": to_iso(row[10]) if row[10] not in ("", None) else None,
            "result": str(row[11]) if row[11] else "",
            "riskAmount": to_num(row[12]),
        })

    # Finance series: aggregate payments by month.
    by_month: dict[str, dict[str, float]] = {}
    for payment in payments:
        key = payment["date"][:7]
        point = by_month.setdefault(key, {"incoming": 0.0, "outgoing": 0.0})
        point["incoming" if payment["direction"] == "Приход" else "outgoing"] += payment["amount"]
    finance_series = []
    for key in sorted(by_month)[-6:]:
        point = by_month[key]
        year, month = map(int, key.split("-"))
        finance_series.append({
            "month": MONTHS[month - 1],
            "incoming": round(point["incoming"]),
            "outgoing": round(point["outgoing"]),
            "net": round(point["incoming"] - point["outgoing"]),
        })

    # Calendar.
    calendar = []
    for contract in contracts:
        if contract["status"] in ("Закрыт", "Расторгнут"):
            continue
        calendar.append({
            "id": f"CAL-{contract['id']}", "date": contract["dueDate"], "type": "Договор",
            "title": contract["subject"], "counterparty": contract["counterparty"],
            "amount": contract["amount"], "owner": contract["owner"], "status": contract["status"],
            "source": "Договоры",
        })
    for employee in employees:
        for document in employee["documents"]:
            if document["status"] == "ok" or not document["expiresAt"]:
                continue
            calendar.append({
                "id": f"CAL-{employee['id']}-{document['type']}", "date": document["expiresAt"],
                "type": "Документ", "title": f"{document['type']} · {employee['name']}",
                "owner": employee["owner"],
                "status": "Просрочен" if document["status"] == "expired" else "Истекает",
                "source": "Люди и допуски",
            })
    for task in tasks:
        if task["status"] == "Закрыто":
            continue
        calendar.append({
            "id": f"CAL-{task['id']}", "date": task["dueDate"], "type": "Поручение",
            "title": task["title"], "owner": task["owner"], "status": task["status"],
            "source": "Поручения",
        })
    for payment in payments:
        if payment["status"] != "План":
            continue
        calendar.append({
            "id": f"CAL-{payment['id']}", "date": payment["dueDate"] or payment["date"], "type": "Платёж",
            "title": f"{payment['category']} · {payment['counterparty']}",
            "counterparty": payment["counterparty"], "amount": payment["amount"],
            "status": "Запланирован", "source": "Движение денег",
        })
    calendar.sort(key=lambda item: item["date"])

    # Overview.
    critical = [c for c in contracts if c["status"] == "Просрочен"]
    warning = [c for c in contracts if c["status"] == "В работе" and 0 <= day_diff(c["dueDate"], today) <= 7]
    docs = [d for e in employees for d in e["documents"]]
    docs_expired = sum(1 for d in docs if d["status"] == "expired")
    docs_expiring = sum(1 for d in docs if d["status"] == "expiring")
    docs_missing = sum(1 for d in docs if d["status"] == "missing")
    receivables = sum(p["amount"] for p in payments if p["direction"] == "Приход" and p["status"] == "План" and (p["dueDate"] or p["date"]) < today)
    planned_out = sum(p["amount"] for p in payments if p["direction"] == "Расход" and p["status"] == "План" and (p["dueDate"] or p["date"]) <= (date.fromisoformat(today) + timedelta(days=30)).isoformat())
    planned_in = sum(p["amount"] for p in payments if p["direction"] == "Приход" and p["status"] == "План" and today <= (p["dueDate"] or p["date"]) <= (date.fromisoformat(today) + timedelta(days=30)).isoformat())
    cash_gap = max(0, planned_out - planned_in)
    doc_risk = (docs_expired + docs_missing) * 50_000
    penalties = sum(c["penaltyAmount"] for c in contracts)
    total_at_risk = sum(c["penaltyAmount"] for c in critical) + receivables + cash_gap + doc_risk
    current_finance = finance_series[-1] if finance_series else {"incoming": 0, "outgoing": 0, "net": 0}

    top = sorted(
        [c for c in contracts if c["status"] == "Просрочен" or (c["status"] == "В работе" and day_diff(c["dueDate"], today) <= 7)],
        key=lambda c: c["dueDate"],
    )[:5]

    actions = [
        {
            "title": f"{c['nextAction']} · {c['subject']}",
            "detail": f"Просрочка {c['overdueDays']} дн. · {c['owner']}" if c["overdueDays"] else f"Срок {c['dueDate']} · {c['owner']}",
            "href": "#contracts",
        }
        for c in top[:3]
    ]

    sources = [
        {"name": "01. Договоры и обязательства", "status": "Подключено", "rows": len(contracts), "filled": 96, "errors": [], "updatedAt": updated_at},
        {"name": "02. Движение денег", "status": "Подключено", "rows": len(payments), "filled": 92, "errors": [], "updatedAt": updated_at},
        {"name": "03. Люди и допуски", "status": "Подключено", "rows": len(employees), "filled": 88, "errors": [], "updatedAt": updated_at},
        {"name": "04. Поручения и сроки", "status": "Проверка", "rows": len(tasks), "filled": 90, "errors": [], "updatedAt": updated_at},
    ]

    payload = {
        "today": today,
        "company": company,
        "updatedAt": updated_at,
        "contracts": contracts,
        "payments": payments,
        "employees": employees,
        "tasks": tasks,
        "financeSeries": finance_series,
        "calendar": calendar,
        "sources": sources,
        "overview": {
            "critical": {"count": len(critical), "amount": sum(c["amount"] for c in critical)},
            "warning": {"count": len(warning), "amount": sum(c["amount"] for c in warning)},
            "penalties": penalties,
            "documents": {"expired": docs_expired, "expiring": docs_expiring, "missing": docs_missing},
            "moneyAtRisk": {"total": total_at_risk, "cashGap": cash_gap, "receivablesOverdue": receivables,
                            "penalties": penalties, "documents": doc_risk},
            "finance": current_finance,
        },
        "topObligations": top,
        "actions": actions,
    }

    target = Path(__file__).resolve().parents[3] / "frontend" / "src" / "monitor" / "sheetData.ts"
    target.write_text("export const raw = " + json.dumps(payload, ensure_ascii=False, indent=2) + " as const;\n", encoding="utf-8")
    print(f"Wrote {target} ({len(contracts)} contracts, {len(payments)} payments, {len(employees)} employees, {len(tasks)} tasks)")


if __name__ == "__main__":
    main()
