"""Opt-in integration test. Run only on a migrated, isolated local PostgreSQL."""
import os
from datetime import date, timedelta
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.company import Company
from app.models.enums import UserRole
from app.models.user import User
from app.services.task_sheets import STAFF_HEADER, TASK_HEADER, sync_task_sheets

EXPECTED_TEST_URL = os.environ.get("TASK_AUTOMATION_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(
    not EXPECTED_TEST_URL or settings.DATABASE_RUNTIME_URL or settings.DATABASE_WORKER_URL
    or settings.DATABASE_URL != EXPECTED_TEST_URL or urlsplit(EXPECTED_TEST_URL).hostname not in ("localhost", "127.0.0.1"),
    reason="Requires an explicitly selected and migrated loopback test database",
)


async def create_manager(role):
    async with AsyncSessionLocal.begin() as db:
        company = Company(name="Isolated task QA")
        db.add(company)
        await db.flush()
        user = User(company_id=company.id, email=f"{uuid4()}@example.test", full_name="Task QA",
                    role=role, password_hash="disabled-in-test")
        db.add(user)
        await db.flush()
        access = create_access_token(str(user.id), str(company.id), user.role.value)
        return company.id, {"Authorization": f"Bearer {access}"}


class FakeSheet:
    def __init__(self):
        self.rows = [list(TASK_HEADER)]
        self.staff = [list(STAFF_HEADER)]

    def snapshot(self):
        return self.rows.copy(), self.staff.copy()

    def append(self, target, rows):
        table = self.rows if "Поручения" in target else self.staff
        table.extend(rows)

    def update_statuses(self, updates):
        from app.services.task_sheets import LABELS

        for number, status in updates:
            self.rows[number - 1][5] = LABELS[status]


@pytest.mark.asyncio
async def test_manual_and_sheet_task_delivery_are_tenant_scoped_and_repeatable(monkeypatch):
    company, manager = await create_manager(UserRole.MANAGER)
    _, outsider = await create_manager(UserRole.MANAGER)
    _, viewer = await create_manager(UserRole.VIEWER)
    monkeypatch.setattr(settings, "TASK_TELEGRAM_ENABLED", True)
    monkeypatch.setattr(settings, "TASK_SHEETS_COMPANY_ID", company)

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        roster = "/api/v1/task-staff"
        task_api = "/api/v1/tasks"
        staff_payload = {"code": "EMP-007", "name": "Анна Тестова", "role": "engineer"}
        assert (await client.post(roster, json=staff_payload, headers=viewer)).status_code == 403
        created = await client.post(roster, json=staff_payload, headers=manager)
        assert created.status_code == 201
        staff = created.json()["data"]
        assert (await client.post(roster, json=staff_payload, headers=manager)).status_code == 409
        assert (await client.get(roster, headers=outsider)).json()["data"]["staff"] == []
        due = (date.today() + timedelta(days=3)).isoformat()
        fields = {"task_title": "Проверить объект", "staff_id": staff["id"], "due_date": due,
                  "responsible_person": "Подменённое имя", "description": "Комментарий для исполнителя"}
        assert (await client.post(task_api, headers=viewer, json=fields)).status_code == 403
        assert (await client.post(task_api, headers=outsider, json=fields)).status_code == 422
        new = await client.post(task_api, headers=manager, json=fields)
        assert new.status_code == 201, new.text
        task = new.json()["data"]
        assert task["responsible_person"] == staff_payload["name"]
        assert task["telegram_delivery_status"] == "waiting_link"
        assert task["sheet_delivery_status"] == "pending"

        sheet = FakeSheet()
        sheet.rows.extend([
            ["TASK-001", "EMP-007", "Создано в таблице", due, "Проверка", "Открыто", ""],
            ["TASK-002", "UNKNOWN", "Неизвестный ответственный", due, "", "", ""],
            ["TASK-003", "EMP-007", "Дублированный ID", due, "", "", ""],
            ["TASK-003", "EMP-007", "Дублированный ID", due, "", "", ""],
        ])
        await sync_task_sheets(company, sheet)
        await sync_task_sheets(company, sheet)
        assert len([row for row in sheet.rows if row[0].startswith("APP-")]) == 1
        assert len(sheet.staff) == 2

        result = await client.get(task_api, headers=manager)
        assert result.status_code == 200
        tasks = {item["task_title"]: item for item in result.json()["data"]}
        assert set(tasks) == {"Проверить объект", "Создано в таблице"}
        assert tasks["Проверить объект"]["sheet_delivery_status"] == "sent"
        from_sheet = tasks["Создано в таблице"]
        assert from_sheet["sheet_managed"]
        assert from_sheet["telegram_delivery_status"] in {"pending", "waiting_link"}
        imported_url = f"{task_api}/{from_sheet['id']}/status"
        assert (await client.patch(imported_url, headers=outsider, json={"status": "completed"})).status_code == 404
        assert (await client.patch(imported_url, headers=manager, json={"status": "completed"})).status_code == 200
        assert (await client.patch(f"{task_api}/{task['id']}/status", headers=manager,
                                   json={"status": "in_progress"})).status_code == 200
        sheet.rows.insert(1, [])
        await sync_task_sheets(company, sheet)
        assert sheet.rows[2] == ["TASK-001", "EMP-007", "Создано в таблице", due, "Проверка", "Выполнено", ""]
        assert next(row for row in sheet.rows if row and row[0].startswith("APP-"))[5] == "В работе"
        exported = next(row for row in sheet.rows if row and row[0].startswith("APP-"))
        exported[5] = "Открыто"
        await sync_task_sheets(company, sheet)
        assert exported[5] == "В работе"
        # The deadline is inclusive and both directions still work after it expires.
        monkeypatch.setattr("app.services.task_sheets.task_today", lambda: date.fromisoformat(due))
        await sync_task_sheets(company, sheet)
        assert exported[5] == "В работе"
        monkeypatch.setattr("app.services.task_sheets.task_today", lambda: date.fromisoformat(due) + timedelta(days=1))
        await sync_task_sheets(company, sheet)
        assert exported[5] == "Просрочено"
        assert sheet.rows[2][5] == "Выполнено"
        for row in (exported, sheet.rows[2]):
            row[5] = "Выполнено"
        await sync_task_sheets(company, sheet)
        items = (await client.get(task_api, headers=manager)).json()["data"]
        assert {item["status"] for item in items} == {"completed"}
        exported[5] = "В работе"
        await sync_task_sheets(company, sheet)
        assert exported[5] == "Просрочено"
        monkeypatch.setattr("app.services.task_sheets.task_today", date.today)
        sheet.rows[2][5] = "Открыто"
        await sync_task_sheets(company, sheet)
        items = (await client.get(task_api, headers=manager)).json()["data"]
        imported = next(item for item in items if item["id"] == from_sheet["id"])
        assert imported["status"] == "in_progress"
        assert imported["sheet_delivery_status"] == "sent"
        # Manual overdue survives a future due date and is visible in the API.
        exported[5] = "Просрочено"
        await sync_task_sheets(company, sheet)
        items = (await client.get(task_api, headers=manager, params={"status": "overdue"})).json()["data"]
        assert any(item["id"] == task["id"] and item["status"] == "overdue" for item in items)
        assert (await client.patch(imported_url, headers=manager, json={"status": "overdue"})).status_code == 200
        await sync_task_sheets(company, sheet)
        assert sheet.rows[2][5] == "Просрочено"
        assert (await client.patch(imported_url, headers=manager, json={"status": "in_progress"})).status_code == 200
        await sync_task_sheets(company, sheet)
        sheet.rows.append(sheet.rows[2].copy())
        assert (await client.patch(imported_url, headers=manager, json={"status": "in_progress"})).status_code == 200
        await sync_task_sheets(company, sheet)
        assert sheet.rows[2][5] == sheet.rows[-1][5] == "В работе"
        items = (await client.get(task_api, headers=manager)).json()["data"]
        imported = next(item for item in items if item["id"] == from_sheet["id"])
        assert imported["status"] == "in_progress"
        assert imported["sheet_delivery_status"] == "pending"
        assert (await client.delete(f"{roster}/{staff['id']}", headers=outsider)).status_code == 404
        assert (await client.delete(f"{roster}/{staff['id']}", headers=manager)).status_code == 200
        assert (await client.get(roster, headers=manager)).json()["data"]["staff"] == []
        await sync_task_sheets(company, sheet)
        assert len(sheet.staff) == 2
        assert len((await client.get(task_api, headers=manager)).json()["data"]) == 2
        assert (await client.get(task_api, headers=outsider)).json()["data"] == []

    async with AsyncSessionLocal.begin() as db:
        count = await db.scalar(text("SELECT count(*) FROM task_delivery WHERE company_id=:company AND kind='telegram'"),
                                {"company": company})
        assert count == 2
