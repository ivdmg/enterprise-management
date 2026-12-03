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
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app.core.config import settings
from app.core.database import async_session_factory, set_tenant_context
from app.models.enums import TaskStatus

logger = logging.getLogger(__name__)

TASK_RANGE = "'Поручения'!A:G"
STAFF_RANGE = "'Сотрудники'!A:C"
TASK_HEADER = ("ID поручения", "ID сотрудника", "Поручение", "Срок", "Комментарий", "Статус", "Объект/контракт")
STAFF_HEADER = ("ID сотрудника", "Сотрудник", "Роль")
STATUSES = {"открыто": "in_progress", "в работе": "in_progress", "закрыто": "completed", "выполнено": "completed", "просрочено": "overdue"}
LABELS = {"in_progress": "В работе", "completed": "Выполнено", "overdue": "Просрочено"}


def task_today() -> date:
    return datetime.now(ZoneInfo(settings.TASK_AUTOMATION_TIMEZONE)).date()


def effective_task_status(status: str, due: date | None, today: date) -> TaskStatus:
    if status == TaskStatus.COMPLETED:
        return TaskStatus.COMPLETED
    if status == TaskStatus.OVERDUE or (due and due < today):
        return TaskStatus.OVERDUE
    return TaskStatus.IN_PROGRESS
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
        self._status_rule_ready = False

    def ensure_status_choices(self):
        if self._status_rule_ready:
            return
        sheets = _service().spreadsheets()
        result = sheets.get(
            spreadsheetId=self.spreadsheet_id, fields="sheets(properties(sheetId,title))",
        ).execute(num_retries=0)
        sheet_id = next(item["properties"]["sheetId"] for item in result["sheets"]
                        if item["properties"]["title"] == "Поручения")
        sheets.batchUpdate(spreadsheetId=self.spreadsheet_id, body={"requests": [{
            "setDataValidation": {
                "range": {"sheetId": sheet_id, "startRowIndex": 1, "startColumnIndex": 5, "endColumnIndex": 6},
                "rule": {
                    "condition": {"type": "ONE_OF_LIST", "values": [
                        {"userEnteredValue": label} for label in LABELS.values()
                    ]},
                    "strict": True,
                    "showCustomUi": True,
                },
            },
        }]}).execute(num_retries=0)
        self._status_rule_ready = True

    def snapshot(self):
        result = _service().spreadsheets().values().batchGet(
            spreadsheetId=self.spreadsheet_id, ranges=[TASK_RANGE, STAFF_RANGE],
            valueRenderOption="UNFORMATTED_VALUE", dateTimeRenderOption="SERIAL_NUMBER",
        ).execute(num_retries=0)
        return tuple(entry.get("values", []) for entry in result["valueRanges"])

    def append(self, target: str, rows):
        if rows:
            if target == TASK_RANGE:
                self._status_rule_ready = False
            _service().spreadsheets().values().append(
                spreadsheetId=self.spreadsheet_id, range=target,
                valueInputOption="RAW", insertDataOption="INSERT_ROWS", body={"values": rows},
            ).execute(num_retries=0)


    def update_statuses(self, updates: list[tuple[int, str]]) -> None:
        _service().spreadsheets().values().batchUpdate(
            spreadsheetId=self.spreadsheet_id,
            body={
                "valueInputOption": "RAW",
                "data": [
                    {"range": f"'Поручения'!F{row}", "values": [[LABELS[status]]]}
                    for row, status in updates
                ],
            },
        ).execute(num_retries=0)


def status_rows(rows) -> dict[str, list[int]]:
    positions: dict[str, list[int]] = {}
    for number, row in enumerate(rows[1:], start=2):
        if row and str(row[0]).strip():
            positions.setdefault(str(row[0]).strip().upper(), []).append(number)
    return positions


async def lock_task_sheets(db, company_id: UUID, *, wait: bool = False):
    function = "pg_advisory_xact_lock" if wait else "pg_try_advisory_xact_lock"
    return await db.scalar(text(
        f"SELECT {function}(hashtextextended(:scope, 0))"
    ), {"scope": f"task-sheets:{company_id}"})


async def queue_sheet_status(db, company_id: UUID, task_id: UUID):
    await db.execute(text("""
        INSERT INTO task_delivery (company_id,task_id,kind,status)
        VALUES (:company,:task,'sheets','pending')
        ON CONFLICT (company_id,task_id,kind) DO UPDATE SET
          status='pending', attempts=0, available_at=now(), last_error=NULL
    """), {"company": company_id, "task": task_id})


async def _enqueue_telegram(db, company_id, task_id):
    await db.execute(text("""
        INSERT INTO task_delivery (id, company_id, task_id, kind, status)
        VALUES (:id, :company, :task, 'telegram', 'pending')
        ON CONFLICT (company_id, task_id, kind) DO UPDATE SET
          status='pending', attempts=0, available_at=now(), last_error=NULL, delivered_at=NULL
    """), {"id": uuid4(), "company": company_id, "task": task_id})


async def _import(db, company_id, rows, staff_by_code, today):
    unknown = 0
    for row in rows:
        staff = staff_by_code.get(row.staff_code)
        if not staff or not staff["active"]:
            unknown += 1
            continue
        existing = (await db.execute(text("""
            SELECT t.id, t.staff_id, t.deleted_at, t.status::text AS status,
                   EXISTS (
                       SELECT 1 FROM task_delivery d
                       WHERE d.company_id=t.company_id AND d.task_id=t.id AND d.kind='sheets'
                         AND d.status IN ('pending', 'failed')
                   ) AS status_queued
            FROM operational_tasks t WHERE t.company_id=:company AND t.sheet_task_id=:code
            FOR UPDATE
        """), {"company": company_id, "code": row.code})).mappings().one_or_none()
        if existing and existing["deleted_at"]:
            continue
        values = {
            "id": existing["id"] if existing else uuid4(), "company": company_id,
            "staff": staff["id"], "name": staff["name"], "role": staff["role"],
            "title": row.title, "due": row.due,
            "status": existing["status"] if existing and existing["status_queued"]
            else effective_task_status(row.status, row.due, today).value,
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
        if not await lock_task_sheets(db, company_id):
            return
        rows, staff_rows = await asyncio.to_thread(client.snapshot)
        tasks, _, rejected = parse_tasks(rows)
        positions = status_rows(rows)
        staff_rows = _sheet_rows(staff_rows, STAFF_HEADER)
        staff = (await db.execute(text("""
            SELECT id, code, name, role, active FROM task_staff WHERE company_id=:company
            ORDER BY code
        """), {"company": company_id})).mappings().all()
        staff_by_code = {row["code"].upper(): row for row in staff}
        today = task_today()
        unknown = await _import(db, company_id, tasks, staff_by_code, today)
        if rejected or unknown:
            logger.warning("Task sheet has %s invalid rows and %s unavailable assignees", rejected, unknown)

        # Match by unique task ID. A pending cabinet edit wins until it is published.
        imported_codes = {row.code for row in tasks}
        sheet_statuses = {
            code: str(next(iter(rows[numbers[0] - 1][5:6]), ""))
            for code, numbers in positions.items()
            if len(numbers) == 1 and (APP_CODE.fullmatch(code) or code in imported_codes)
        }
        if sheet_statuses:
            await db.execute(text("""
                UPDATE operational_tasks t
                SET status=CAST(sheet.state AS task_status_enum), updated_at=now()
                FROM unnest(CAST(:codes AS text[]),CAST(:states AS text[])) AS sheet(code,state)
                WHERE t.company_id=:company AND t.deleted_at IS NULL
                  AND upper(t.sheet_task_id)=sheet.code AND sheet.state IS NOT NULL
                  AND t.status::text IS DISTINCT FROM sheet.state
                  AND NOT EXISTS (
                     SELECT 1 FROM task_delivery d
                     WHERE (d.company_id,d.task_id)=(t.company_id,t.id)
                       AND d.kind='sheets' AND d.status IN ('pending','failed')
                  )
            """), {"company": company_id, "codes": list(sheet_statuses),
                    "states": [STATUSES.get(label.strip().casefold()) if APP_CODE.fullmatch(code) else None
                               for code, label in sheet_statuses.items()]})

        await db.execute(text("""
            UPDATE operational_tasks
            SET status=CAST(CASE WHEN due_date<:today THEN 'overdue' ELSE 'in_progress' END AS task_status_enum),
                updated_at=now()
            WHERE company_id=:company AND sheet_task_id IS NOT NULL AND deleted_at IS NULL AND status NOT IN ('completed','overdue')
              AND status::text IS DISTINCT FROM CASE WHEN due_date<:today THEN 'overdue' ELSE 'in_progress' END
        """), {"company": company_id, "today": today})

        if sheet_statuses:
            await db.execute(text("""
                INSERT INTO task_delivery (company_id,task_id,kind,status)
                SELECT t.company_id,t.id,'sheets','pending'
                FROM operational_tasks t
                JOIN unnest(CAST(:codes AS text[]),CAST(:labels AS text[])) AS sheet(code,label)
                  ON upper(t.sheet_task_id)=sheet.code
                JOIN unnest(CAST(:states AS text[]),CAST(:display AS text[])) AS canonical(state,label)
                  ON t.status::text=canonical.state
                WHERE t.company_id=:company AND t.deleted_at IS NULL AND sheet.label IS DISTINCT FROM canonical.label
                ON CONFLICT (company_id,task_id,kind) DO UPDATE SET
                    status='pending', attempts=0,available_at=now(), last_error=NULL
                WHERE task_delivery.status='sent'
            """), {"company": company_id, "codes": list(sheet_statuses), "labels": list(sheet_statuses.values()),
                    "states": list(LABELS), "display": list(LABELS.values())})

        deliveries = (await db.execute(text("""
            SELECT d.id, d.delivered_at, t.sheet_task_id, t.task_title, t.due_date, t.description, t.related_contract,
                   t.status::text AS status, t.deleted_at, s.code
            FROM task_delivery d
            JOIN operational_tasks t ON t.id=d.task_id AND t.company_id=d.company_id
            LEFT JOIN task_staff s ON s.id=t.staff_id AND s.company_id=t.company_id
            WHERE d.company_id=:company AND d.kind='sheets' AND d.status='pending'
              AND d.available_at <= now()
            ORDER BY d.available_at LIMIT 100 FOR UPDATE OF d SKIP LOCKED
        """), {"company": company_id})).mappings().all()
        outgoing = []
        updates = []
        to_update = []
        to_append = []
        completed = []
        skipped = []
        failed = []
        for delivery in deliveries:
            code = delivery["sheet_task_id"]
            if delivery["deleted_at"] or not code:
                skipped.append(delivery["id"])
                continue
            matches = positions.get(code.upper(), [])
            if len(matches) == 1:
                number = matches[0]
                row = rows[number - 1]
                if len(row) > 5 and row[5] == LABELS[delivery["status"]]:
                    completed.append(delivery["id"])
                else:
                    updates.append((number, delivery["status"]))
                    to_update.append(delivery["id"])
            elif matches or not APP_CODE.fullmatch(code) or delivery["delivered_at"]:
                failed.append(delivery["id"])
            elif not delivery["code"] or not delivery["due_date"]:
                skipped.append(delivery["id"])
            else:
                to_append.append(delivery["id"])
                outgoing.append([
                    code, delivery["code"], delivery["task_title"], delivery["due_date"].isoformat(),
                    delivery["description"] or "", LABELS[delivery["status"]], delivery["related_contract"] or "",
                ])

        async def record_failure(ids, message):
            await db.execute(text("""
                UPDATE task_delivery SET attempts=attempts+1,
                  status=CASE WHEN attempts >= 7 THEN 'failed' ELSE 'pending' END,
                  available_at=now() + make_interval(secs => LEAST(1800, 30 * (2 ^ attempts)::int)),
                  last_error=:message
                WHERE company_id=:company AND id = ANY(CAST(:ids AS uuid[]))
            """), {"company": company_id, "ids": ids, "message": message})

        if failed:
            await record_failure(failed, "Task ID is missing or duplicated in Google Sheets")

        # Update existing rows before appending. After an ambiguous append, the
        # next snapshot identifies the existing row by its stable ID.
        for ids, operation, args in (
            (to_update, client.update_statuses, (updates,)),
            (to_append, client.append, (TASK_RANGE, outgoing)),
        ):
            if not ids:
                continue
            try:
                await asyncio.to_thread(operation, *args)
            except Exception as error:
                logger.warning("Task sheet publication unavailable (%s)", type(error).__name__)
                await record_failure(ids, "Google Sheets write could not be confirmed")
            else:
                completed.extend(ids)
        if completed or skipped:
            await db.execute(text("""
                UPDATE task_delivery SET
                  status=CASE WHEN id = ANY(CAST(:completed AS uuid[])) THEN 'sent' ELSE 'skipped' END,
                  delivered_at=CASE WHEN id = ANY(CAST(:completed AS uuid[])) THEN now() END, last_error=NULL
                WHERE company_id=:company AND id = ANY(CAST(:ids AS uuid[]))
            """), {"company": company_id, "completed": completed, "ids": completed + skipped})

        staff_codes = {str(row[0]).strip().upper() for row in staff_rows}
        try:
            await asyncio.to_thread(client.append, STAFF_RANGE, [
                [row["code"], row["name"], row["role"]]
                for row in staff if row["active"] and row["code"].upper() not in staff_codes
            ])
        except Exception as error:
            logger.warning("Task staff sheet publication unavailable (%s)", type(error).__name__)


async def run_task_sheets():
    company = settings.TASK_SHEETS_COMPANY_ID
    workbook = settings.TASK_SHEETS_SPREADSHEET_ID
    if not company or not workbook:
        return
    company_id = UUID(str(company))
    client = SheetClient(workbook)
    while True:
        try:
            await sync_task_sheets(company_id, client)
            await asyncio.to_thread(client.ensure_status_choices)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.warning("Task sheet synchronization stopped for this pass (%s)", type(error).__name__)
        await asyncio.sleep(settings.TASK_SHEETS_POLL_SECONDS)
