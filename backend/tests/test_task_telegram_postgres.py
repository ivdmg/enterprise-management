"""Integration checks. Opt in with an ephemeral loopback PostgreSQL URL."""

import os
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from fastapi import HTTPException, Response
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import task_telegram as api
from app.core.database import TenantSession, set_tenant_context
from app.services import task_telegram as telegram

DB_URL = os.environ.get("TASK_TELEGRAM_TEST_DB")
pytestmark = pytest.mark.skipif(not DB_URL, reason="Set TASK_TELEGRAM_TEST_DB to an isolated local database")


@pytest.mark.asyncio
async def test_invite_replay_tenant_isolation_delivery_and_digest(monkeypatch):
    url = make_url(DB_URL)
    assert url.host in {"localhost", "127.0.0.1", "::1"} and "test" in (url.username or "")
    engine = create_async_engine(url)
    sessions = async_sessionmaker(engine, sync_session_class=TenantSession, expire_on_commit=False)
    monkeypatch.setattr(telegram, "async_session_factory", sessions)
    monkeypatch.setattr(api, "telegram_ready", lambda: True)
    monkeypatch.setattr(api, "settings", SimpleNamespace(TASK_TELEGRAM_BOT_USERNAME="task_test_bot"))
    sender = AsyncMock()
    monkeypatch.setattr(telegram, "send_message", sender)
    company, other = uuid4(), uuid4()
    chat = 100000000 + company.int % 100000000
    manager = SimpleNamespace(company_id=company)
    stranger = SimpleNamespace(company_id=other)
    task, foreign_task = uuid4(), uuid4()
    today = date(2026, 12, 3)

    async def create_staff(tenant, name):
        async with sessions.begin() as db:
            await set_tenant_context(db, tenant.company_id)
            response = await api.add_staff(api.StaffInput(code="emp-1", name=name, role="ceo"), tenant, db)
            return response.data.id

    async def read_directory(tenant):
        async with sessions.begin() as db:
            await set_tenant_context(db, tenant.company_id)
            response = await api.list_staff(tenant, db, Response())
            return response.data.staff

    async def invite(tenant, staff):
        async with sessions.begin() as db:
            await set_tenant_context(db, tenant.company_id)
            headers = Response()
            response = await api.create_invite(staff, tenant, db, headers)
            assert headers.headers["Cache-Control"] == "no-store"
            return parse_qs(urlsplit(response.data.link).query)["start"][0]

    try:
        async with sessions.begin() as db:
            await db.execute(text("""
                INSERT INTO companies (id, name, timezone, is_active, created_at, updated_at)
                VALUES (:a,'Telegram integration test A','Europe/Samara',true,now(),now()),
                       (:b,'Telegram integration test B','Europe/Samara',true,now(),now())
            """), {"a": company, "b": other})

        staff = await create_staff(manager, "Telegram A")
        foreign_staff = await create_staff(stranger, "Telegram B")
        with pytest.raises(HTTPException) as not_found:
            await invite(stranger, staff)
        assert not_found.value.status_code == 404

        async with sessions.begin() as db:
            for tenant, employee, task_id, title in (
                (company, staff, task, "Поручение А"),
                (other, foreign_staff, foreign_task, "Чужое поручение"),
            ):
                await db.execute(text("""
                    INSERT INTO operational_tasks (
                        company_id,id,staff_id,task_title,due_date,status,priority,
                        estimated_penalty_amount,penalty_amount,created_at,updated_at
                    ) VALUES (:company,:task,:staff,:title,:due,'pending','medium',0,0,now(),now())
                """), {"company": tenant, "task": task_id, "staff": employee,
                       "title": title, "due": today + timedelta(days=30)})
                await db.execute(text("""
                    INSERT INTO task_delivery (company_id,task_id,kind,status)
                    VALUES (:company,:task,'telegram','pending')
                """), {"company": tenant, "task": task_id})

        assert await telegram._deliver_one(None, company)
        sender.assert_not_awaited()
        old_token = await invite(manager, staff)
        token = await invite(manager, staff)
        directory = await read_directory(manager)
        assert len(directory) == 1 and directory[0].id == staff and directory[0].invite_pending
        assert not (await read_directory(stranger))[0].invite_pending
        assert "недействительна" in await telegram._bind_chat(chat, old_token)
        assert "подключён" in await telegram._bind_chat(chat, token)
        linked = (await read_directory(manager))[0]
        assert linked.telegram_connected and not linked.invite_pending
        assert "недействительна" in await telegram._bind_chat(chat, token)
        assert "уже подключён" in await telegram._bind_chat(chat, await invite(stranger, foreign_staff))
        assert await telegram._deliver_one(None, company)
        assert not await telegram._deliver_one(None, company)
        sender.assert_awaited_once()
        assert sender.await_args.args[1] == chat
        assert "Поручение А" in sender.await_args.args[2]
        assert "Чужое поручение" not in await telegram._task_list_reply(chat, "/tasks")

        assert await telegram._digest_one(None, company, today)
        assert "Поручение А" in sender.await_args.args[2]
        assert not await telegram._digest_one(None, company, today)
        assert sender.await_count == 2

        async with sessions.begin() as db:
            await set_tenant_context(db, company)
            await api.disconnect(staff, manager, db)
        assert "персональную ссылку" in await telegram._task_list_reply(chat, "/tasks")
    finally:
        try:
            async with sessions.begin() as db:
                await db.execute(text("DELETE FROM companies WHERE id IN (:company,:other)"), {
                    "company": company, "other": other,
                })
        finally:
            await engine.dispose()
