"""Synchronize operational tasks with an explicitly configured Google Sheet."""
import asyncio
import base64
import binascii
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timedelta
import json
import logging
from pathlib import Path
import re
from uuid import UUID, uuid4

from sqlalchemy import text

from app.core.config import settings
from app.core.database import async_session_factory, set_tenant_context

logger = logging.getLogger(__name__)

TASK_RANGE = "'Поручения'!A:G"
STAFF_RANGE = "'Сотрудники'!A:C"
TASK_HEADER = ("ID поручения", "ID сотрудника", "Поручение", "Срок", "Комментарий", "Статус", "Объект/контракт")
STAFF_HEADER = ("ID сотрудника", "Сотрудник", "Роль")
STATUSES = {"открыто": "pending", "в работе": "in_progress", "закрыто": "completed", "просрочено": "overdue"}
LABELS = {value: key.capitalize() for key, value in STATUSES.items()}
TASK_CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}")
APP_CODE = re.compile(r"APP-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", re.IGNORECASE)


@dataclass(frozen=True)
class SheetTask:
    code: str
    staff_code: str
    title: str
    due: date
    description: str | None
    status: str
    related_contract: str | None


def _google_date(value) -> date:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if not 1 <= value <= 2_958_465 or value != int(value):
            raise ValueError("Invalid Sheets day")
        return date(1899, 12, 30) + timedelta(days=int(value))
    for pattern in ("%Y-%m-%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(str(value).strip(), pattern).date()
        except ValueError:
            continue
    raise ValueError("Use a date or ISO date string")


def _sheet_rows(rows, header):
    if not rows or tuple(rows[0]) != header:
        raise ValueError("Google Sheet header does not match the task template")
    return [row for row in rows[1:] if row and any(value != "" for value in row)]


def parse_tasks(rows) -> tuple[list[SheetTask], set[str], int]:
    records = _sheet_rows(rows, TASK_HEADER)
    identifiers = Counter(str(row[0]).strip().upper() for row in records)
    parsed = []
    rejected = 0
    for row in records:
        code = str(row[0]).strip().upper()
        if APP_CODE.fullmatch(code) and identifiers[code] == 1:
            continue
        if not TASK_CODE.fullmatch(code) or code.startswith("APP-") or identifiers[code] != 1:
            rejected += 1
            continue
        values = [*row, *[""] * len(TASK_HEADER)]
        _, staff, title, raw_due, description, status, contract = values[:len(TASK_HEADER)]
        if not all(isinstance(value, str) for value in (staff, title, description, status, contract)):
            rejected += 1
            continue
        state = STATUSES.get(status.strip().casefold() or "открыто")
        if not staff.strip() or not 1 <= len(title.strip()) <= 500 or not state or len(contract.strip()) > 255 or len(description.strip()) > 4000:
            rejected += 1
            continue
        try:
            due = _google_date(raw_due)
        except (ValueError, OverflowError):
            rejected += 1
            continue
        parsed.append(SheetTask(code, staff.strip().upper(), title.strip(), due,
                                description.strip() or None, state, contract.strip() or None))
    found = set(identifiers)
    return parsed, found, rejected


def _service():
    from google.oauth2.service_account import Credentials
    from google_auth_httplib2 import AuthorizedHttp
    from googleapiclient.discovery import build
    from httplib2 import Http

    scope = ["https://www.googleapis.com/auth/spreadsheets"]
    configured = settings.GOOGLE_SERVICE_ACCOUNT_JSON
    if configured:
        raw = configured.strip()
        try:
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        except (binascii.Error, UnicodeError):
            pass
        credentials = Credentials.from_service_account_info(json.loads(raw), scopes=scope)
    else:
        path = Path(settings.GOOGLE_DRIVE_CREDENTIALS_PATH)
        if not path.is_absolute():
            path = Path(__file__).resolve().parents[2] / path
        credentials = Credentials.from_service_account_file(str(path), scopes=scope)
    return build("sheets", "v4", http=AuthorizedHttp(credentials, http=Http(timeout=12)))


class SheetClient:
    def __init__(self, spreadsheet_id: str):
        self.spreadsheet_id = spreadsheet_id

    def snapshot(self):
        result = _service().spreadsheets().values().batchGet(
            spreadsheetId=self.spreadsheet_id, ranges=[TASK_RANGE, STAFF_RANGE],
            valueRenderOption="UNFORMATTED_VALUE", dateTimeRenderOption="SERIAL_NUMBER",
        ).execute(num_retries=0)
        return tuple(entry.get("values", []) for entry in result["valueRanges"])

    def append(self, target: str, rows):
        if rows:
            _service().spreadsheets().values().append(
                spreadsheetId=self.spreadsheet_id, range=target,
                valueInputOption="RAW", insertDataOption="INSERT_ROWS", body={"values": rows},
            ).execute(num_retries=0)


async def _enqueue_telegram(db, company_id, task_id):
    await db.execute(text("""
        INSERT INTO task_delivery (id, company_id, task_id, kind, status)
        VALUES (:id, :company, :task, 'telegram', 'pending')
        ON CONFLICT (company_id, task_id, kind) DO UPDATE SET
          status='pending', attempts=0, available_at=now(), last_error=NULL, delivered_at=NULL
    """), {"id": uuid4(), "company": company_id, "task": task_id})


async def _import(db, company_id, rows, staff_by_code):
    unknown = 0
    for row in rows:
        staff = staff_by_code.get(row.staff_code)
        if not staff or not staff["active"]:
            unknown += 1
            continue
        existing = (await db.execute(text("""
            SELECT id, staff_id, deleted_at
            FROM operational_tasks WHERE company_id=:company AND sheet_task_id=:code
            FOR UPDATE
        """), {"company": company_id, "code": row.code})).mappings().one_or_none()
        if existing and existing["deleted_at"]:
            continue
        values = {
            "id": existing["id"] if existing else uuid4(), "company": company_id,
            "staff": staff["id"], "name": staff["name"], "role": staff["role"],
            "title": row.title, "due": row.due, "status": row.status,
            "description": row.description, "code": row.code, "contract": row.related_contract,
        }
        if not existing:
            await db.execute(text("""
                INSERT INTO operational_tasks (
                    id, company_id, staff_id, responsible_person, responsible_role,
                    task_title, due_date, description, related_contract, sheet_task_id,
                    status, priority, estimated_penalty_amount, penalty_amount
                ) VALUES (
                    :id, :company, :staff, :name, :role, :title, :due, :description, :contract, :code,
                    CAST(:status AS task_status_enum), 'medium', 0, 0
                )
            """), values)
        else:
            await db.execute(text("""
                UPDATE operational_tasks
                SET staff_id=:staff, responsible_person=:name, responsible_role=:role,
                    task_title=:title, due_date=:due, description=:description, related_contract=:contract,
                    status=CAST(:status AS task_status_enum), updated_at=now()
                WHERE company_id=:company AND id=:id AND deleted_at IS NULL
                  AND (staff_id, responsible_person, responsible_role, task_title, due_date,
                    description, related_contract, status)
                  IS DISTINCT FROM (:staff, :name, :role, :title, :due,
                    :description, :contract, CAST(:status AS task_status_enum))
            """), values)
        if (settings.TASK_TELEGRAM_ENABLED and row.status != "completed"
                and (not existing or existing["staff_id"] != staff["id"])):
            await _enqueue_telegram(db, company_id, values["id"])
    return unknown


async def sync_task_sheets(company_id: UUID, client: SheetClient):
    async with async_session_factory() as db, db.begin():
        await set_tenant_context(db, company_id)
        lock = await db.scalar(text(
            "SELECT pg_try_advisory_xact_lock(hashtextextended(:scope, 0))"
        ), {"scope": f"task-sheets:{company_id}"})
        if not lock:
            return
        rows, staff_rows = await asyncio.to_thread(client.snapshot)
        tasks, found, rejected = parse_tasks(rows)
        staff_rows = _sheet_rows(staff_rows, STAFF_HEADER)
        staff = (await db.execute(text("""
            SELECT id, code, name, role, active FROM task_staff WHERE company_id=:company
            ORDER BY code
        """), {"company": company_id})).mappings().all()
        staff_by_code = {row["code"].upper(): row for row in staff}
        unknown = await _import(db, company_id, tasks, staff_by_code)
        if rejected or unknown:
            logger.warning("Task sheet has %s invalid rows and %s unavailable assignees", rejected, unknown)

        staff_codes = {str(row[0]).strip().upper() for row in staff_rows}
        try:
            await asyncio.to_thread(client.append, STAFF_RANGE, [
                [row["code"], row["name"], row["role"]]
                for row in staff if row["active"] and row["code"].upper() not in staff_codes
            ])
        except Exception as error:
            logger.warning("Task staff sheet publication unavailable (%s)", type(error).__name__)

        deliveries = (await db.execute(text("""
            SELECT d.id, t.id AS task_id, t.task_title, t.due_date, t.description, t.related_contract,
                   t.status::text AS status, t.deleted_at, s.code
            FROM task_delivery d
            JOIN operational_tasks t ON t.id=d.task_id AND t.company_id=d.company_id
            LEFT JOIN task_staff s ON s.id=t.staff_id AND s.company_id=t.company_id
            WHERE d.company_id=:company AND d.kind='sheets' AND d.status='pending'
              AND d.available_at <= now()
            ORDER BY d.available_at LIMIT 100 FOR UPDATE OF d SKIP LOCKED
        """), {"company": company_id})).mappings().all()
        outgoing = []
        completed = []
        to_append = []
        skipped = []
        for delivery in deliveries:
            code = f"APP-{delivery['task_id']}"
            if delivery["deleted_at"] or not delivery["code"] or not delivery["due_date"]:
                skipped.append(delivery["id"])
                continue
            if code.upper() not in found:
                to_append.append(delivery["id"])
                outgoing.append([
                    code, delivery["code"], delivery["task_title"], delivery["due_date"].isoformat(),
                    delivery["description"] or "", LABELS.get(delivery["status"], ""), delivery["related_contract"] or "",
                ])
            else:
                completed.append(delivery["id"])

        # Read before every attempt. If Google committed an append but the response
        # was lost, its stable ID is recognized on the next pass.
        if to_append:
            try:
                await asyncio.to_thread(client.append, TASK_RANGE, outgoing)
            except Exception as error:
                logger.warning("Task sheet export unavailable (%s)", type(error).__name__)
                await db.execute(text("""
                    UPDATE task_delivery SET attempts=attempts+1,
                      status=CASE WHEN attempts >= 7 THEN 'failed' ELSE 'pending' END,
                      available_at=now() + make_interval(secs => LEAST(1800, 30 * (2 ^ attempts)::int)),
                      last_error='Google Sheets append could not be confirmed'
                    WHERE company_id=:company AND id = ANY(CAST(:ids AS uuid[]))
                """), {"company": company_id, "ids": to_append})
            else:
                completed.extend(to_append)
        if completed or skipped:
            await db.execute(text("""
                UPDATE task_delivery SET
                  status=CASE WHEN id = ANY(CAST(:completed AS uuid[])) THEN 'sent' ELSE 'skipped' END,
                  delivered_at=CASE WHEN id = ANY(CAST(:completed AS uuid[])) THEN now() END, last_error=NULL
                WHERE company_id=:company AND id = ANY(CAST(:ids AS uuid[]))
            """), {"company": company_id, "completed": completed, "ids": completed + skipped})


async def run_task_sheets():
    company = settings.TASK_SHEETS_COMPANY_ID
    workbook = settings.TASK_SHEETS_SPREADSHEET_ID
    if not company or not workbook:
        return
    company_id = UUID(str(company))
    while True:
        try:
            await sync_task_sheets(company_id, SheetClient(workbook))
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.warning("Task sheet synchronization stopped for this pass (%s)", type(error).__name__)
        await asyncio.sleep(settings.TASK_SHEETS_POLL_SECONDS)
