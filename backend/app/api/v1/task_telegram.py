"""Manage employee Telegram enrollment and receive Telegram Bot API webhooks."""

import hmac
import json
import logging
import secrets
from datetime import datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_active_manager
from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.schemas.common import ResponseEnvelope
from app.services.task_telegram import (
    DeliveryError,
    send_message,
    setting_secret,
    telegram_ready,
    telegram_client,
    token_hash,
    webhook_reply,
    send_reply,
)

router = APIRouter(tags=["Task Telegram"])
logger = logging.getLogger(__name__)
Db = Annotated[AsyncSession, Depends(get_db, scope="function")]
Manager = Annotated[User, Depends(get_current_active_manager)]
MAX_UPDATE_BYTES = 64 * 1024
ROLE_IDS = frozenset({"ceo", "coo", "tender", "engineer", "dispatcher", "manager", "lawyer", "procurement", "accountant"})


class StaffInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64,
                                           pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    role: Annotated[str, StringConstraints(max_length=100)] = "manager"


class StaffItem(BaseModel):
    id: UUID
    code: str
    name: str
    role: str | None
    active: bool
    telegram_connected: bool
    invite_pending: bool = False


class StaffDirectory(BaseModel):
    staff: list[StaffItem]
    telegram_enabled: bool


class TelegramInvite(BaseModel):
    link: str
    expires_at: datetime


@router.get("/task-staff", response_model=ResponseEnvelope[StaffDirectory])
async def list_staff(user: Manager, db: Db, response: Response):
    response.headers["Cache-Control"] = "no-store"
    rows = (await db.execute(text("""
        SELECT s.id,s.code,s.name,s.role,s.active,s.telegram_chat_id IS NOT NULL AS telegram_connected,
               EXISTS (
                   SELECT 1 FROM task_telegram_invites i
                   WHERE i.company_id=s.company_id AND i.staff_id=s.id AND i.used_at IS NULL AND i.expires_at>now()
               ) AS invite_pending
        FROM task_staff s WHERE s.company_id=:company AND s.active ORDER BY lower(s.name),s.code
    """), {"company": user.company_id})).mappings().all()
    return ResponseEnvelope.ok(StaffDirectory(
        staff=[StaffItem.model_validate(dict(row)) for row in rows], telegram_enabled=telegram_ready(),
    ))


@router.post("/task-staff", status_code=201, response_model=ResponseEnvelope[StaffItem])
async def add_staff(payload: StaffInput, user: Manager, db: Db):
    if payload.role not in ROLE_IDS:
        raise HTTPException(422, "Неизвестная роль сотрудника")
    row = (await db.execute(text("""
        INSERT INTO task_staff(company_id,id,code,name,role,active)
        VALUES (:company,:id,:code,:name,:role,true)
        ON CONFLICT (company_id,code) DO NOTHING
        RETURNING id,code,name,role,active,false AS telegram_connected
    """), {
        "company": user.company_id, "id": uuid4(), "code": payload.code.upper(),
        "name": payload.name, "role": payload.role,
    })).mappings().one_or_none()
    if row is None:
        raise HTTPException(409, "Сотрудник с таким кодом уже существует")
    return ResponseEnvelope.ok(StaffItem.model_validate(dict(row)))


async def _lock_staff(db, params):
    row = (await db.execute(text("""
        SELECT active,telegram_chat_id FROM task_staff
        WHERE company_id=:company AND id=:staff FOR UPDATE
    """), params)).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Сотрудник не найден")
    return row


async def _invalidate_invites(db, params):
    await db.execute(text("""
        UPDATE task_telegram_invites SET used_at=now()
        WHERE company_id=:company AND staff_id=:staff AND used_at IS NULL
    """), params)


@router.post("/task-staff/{staff_id}/invite", response_model=ResponseEnvelope[TelegramInvite])
async def create_invite(staff_id: UUID, user: Manager, db: Db, response: Response):
    response.headers["Cache-Control"] = "no-store"
    if not telegram_ready():
        raise HTTPException(503, "Telegram для поручений ещё не настроен")
    params = {"company": user.company_id, "staff": staff_id}
    staff = await _lock_staff(db, params)
    if not staff["active"]:
        raise HTTPException(409, "Сотрудник деактивирован")
    if staff["telegram_chat_id"] is not None:
        raise HTTPException(409, "Сначала отключите прежнюю привязку Telegram")
    await _invalidate_invites(db, params)
    token = secrets.token_urlsafe(32)
    expiry = await db.scalar(text("""
        INSERT INTO task_telegram_invites(company_id,staff_id,token_hash,expires_at)
        VALUES (:company,:staff,:hash,now()+interval '24 hours')
        RETURNING expires_at
    """), params | {"hash": token_hash(token)})
    return ResponseEnvelope.ok(TelegramInvite(
        link=f"https://t.me/{settings.TASK_TELEGRAM_BOT_USERNAME}?start={token}", expires_at=expiry,
    ))


@router.delete("/task-staff/{staff_id}/telegram", response_model=ResponseEnvelope[dict[str, bool]])
async def disconnect(staff_id: UUID, user: Manager, db: Db):
    params = {"company": user.company_id, "staff": staff_id}
    await _lock_staff(db, params)
    await _invalidate_invites(db, params)
    await db.execute(text("""
        UPDATE task_staff SET telegram_chat_id=NULL WHERE company_id=:company AND id=:staff
    """), params)
    return ResponseEnvelope.ok({"telegram_connected": False})


@router.delete("/task-staff/{staff_id}", response_model=ResponseEnvelope[dict[str, bool]])
async def deactivate_staff(staff_id: UUID, user: Manager, db: Db):
    params = {"company": user.company_id, "staff": staff_id}
    await _lock_staff(db, params)
    await _invalidate_invites(db, params)
    await db.execute(text("""
        UPDATE task_staff SET active=false,telegram_chat_id=NULL
        WHERE company_id=:company AND id=:staff
    """), params)
    await db.execute(text("""
        UPDATE task_delivery d SET status='skipped',last_error=NULL
        FROM operational_tasks t
        WHERE (d.company_id,d.task_id)=(t.company_id,t.id)
          AND t.company_id=:company AND t.staff_id=:staff
          AND d.kind='telegram' AND d.status IN ('pending','waiting_link')
    """), params)
    return ResponseEnvelope.ok({"active": False})


@router.post("/task-telegram/webhook", include_in_schema=False)
async def telegram_webhook(
    request: Request,
    secret: Annotated[str | None, Header(alias="X-Telegram-Bot-Api-Secret-Token")] = None,
):
    if not telegram_ready() or settings.TASK_TELEGRAM_POLLING:
        raise HTTPException(404, "Интеграция Telegram отключена")
    expected = setting_secret("TASK_TELEGRAM_WEBHOOK_SECRET")
    if not secret or not hmac.compare_digest(secret.encode(), expected.encode()):
        raise HTTPException(403, "Требуется подпись Telegram")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_UPDATE_BYTES:
            raise HTTPException(413, "Слишком большой запрос")
        body.extend(chunk)
    try:
        update = json.loads(body)
    except (ValueError, UnicodeDecodeError, RecursionError):
        raise HTTPException(400, "Некорректный запрос Telegram") from None
    if not isinstance(update, dict):
        raise HTTPException(400, "Некорректный запрос Telegram")
    reply = await webhook_reply(update)
    if reply:
        async with telegram_client(8) as client:
            try:
                await send_reply(client, *reply, sender=send_message)
            except DeliveryError as failure:
                logger.warning("Task Telegram command reply unsuccessful (%s)", failure.code)
    return {"ok": True}
